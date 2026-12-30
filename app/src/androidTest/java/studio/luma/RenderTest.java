package studio.luma;

import static org.junit.Assert.*;

import android.content.Intent;
import android.graphics.*;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import androidx.test.platform.app.InstrumentationRegistry;
import com.arthenica.ffmpegkit.*;
import java.io.*;
import org.json.*;
import org.junit.*;

public class RenderTest {
  Studio activity;

  @Before
  public void open() {
    var inst = InstrumentationRegistry.getInstrumentation();
    activity =
        (Studio)
            inst.startActivitySync(
                new Intent(inst.getTargetContext(), Studio.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    inst.runOnMainSync(
        () ->
            activity
                .getWindow()
                .addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
  }

  @After
  public void close() {
    activity.finish();
  }

  int[] screenOutput(double ratio, boolean video) {
    var mode = activity.getWindowManager().getDefaultDisplay().getMode();
    int a = mode.getPhysicalWidth(), b = mode.getPhysicalHeight();
    double shortEdge = Math.min(Math.min(a, b), Math.max(a, b) / ratio);
    int multiple = video ? 2 : 1;
    return new int[] {
      (int) Math.round(shortEdge * ratio / multiple) * multiple,
      (int) Math.round(shortEdge / multiple) * multiple
    };
  }

  void touch(String selector, int action) throws Exception {
    JSONArray point =
        new JSONArray(
            js(
                "(()=>{const r=document.querySelector('"
                    + selector
                    + "').getBoundingClientRect();return"
                    + " [(r.x+r.width/2)*devicePixelRatio,(r.y+r.height/2)*devicePixelRatio]})()"));
    long now = android.os.SystemClock.uptimeMillis();
    var event =
        android.view.MotionEvent.obtain(
            now, now, action, (float) point.getDouble(0), (float) point.getDouble(1), 0);
    InstrumentationRegistry.getInstrumentation()
        .runOnMainSync(() -> activity.web.dispatchTouchEvent(event));
    event.recycle();
  }

  void dragHeld(String check) throws Exception {
    JSONArray pos =
        new JSONArray(
            js(
                "(()=>{const r=$('.stage canvas').getBoundingClientRect();return"
                    + " [(r.x+r.width*.5)*devicePixelRatio,(r.y+r.height*.5)*devicePixelRatio,r.width*devicePixelRatio]})()"));
    long start = android.os.SystemClock.uptimeMillis();
    for (int i = 0; i <= 13; i++) {
      if (i == 13) waitFor(check);
      var e =
          android.view.MotionEvent.obtain(
              start,
              android.os.SystemClock.uptimeMillis(),
              i == 0 ? 0 : i == 13 ? 1 : 2,
              (float) (pos.getDouble(0) + Math.min(12, i) * pos.getDouble(2) / 60),
              (float) pos.getDouble(1),
              0);
      InstrumentationRegistry.getInstrumentation()
          .runOnMainSync(() -> activity.web.dispatchTouchEvent(e));
      e.recycle();
      Thread.sleep(12);
    }
  }

  void gesture(float x, float y, float dx) throws Exception {
    long start = android.os.SystemClock.uptimeMillis();
    for (int i = 0; i <= 5; i++) {
      int action = i == 0 ? 0 : i == 5 ? 1 : 2;
      var e =
          android.view.MotionEvent.obtain(
              start,
              android.os.SystemClock.uptimeMillis(),
              action,
              x + dx * Math.min(i, 4) / 4,
              y,
              0);
      InstrumentationRegistry.getInstrumentation()
          .runOnMainSync(() -> activity.web.dispatchTouchEvent(e));
      e.recycle();
      Thread.sleep(35);
    }
  }

  @Test
  public void landing() throws Exception {
    waitFor("typeof home==='function'");
    js("home()");
    waitFor("innerHeight>innerWidth");
    assertEquals(
        "true",
        js(
            "[...main.querySelectorAll('button')].map(x=>x.textContent).join(',')==='Photo,Video,Projects'"));
    snapshot("home");
    js("$('.choices button').click()");
    waitFor("modal.open");
    snapshot("picker");
    gesture(10, 10, 0);
    waitFor("!modal.open");
    js(
        "for(const kind of"
            + " ['Photo','Collage','Video'])Studio.save(JSON.stringify({id:'tab'+kind,kind,name:kind+'"
            + " example'}),'');$('.choices button:last-child').click()");
    waitFor("modal.open && !!$('.recent')");
    js("$('.projectTabs button').click()");
    assertEquals(
        "true",
        js(
            "$('.recent').textContent.includes('Photo"
                + " example')&&$('.recent').textContent.includes('Collage"
                + " example')&&!$('.recent').textContent.includes('Video example')"));
    snapshot("tabs");
    js("$('.projectTabs button:last-child').click()");
    assertEquals(
        "true",
        js(
            "$('.recent').textContent.includes('Video"
                + " example')&&!$('.recent').textContent.includes('Photo example')"));
    js(
        "for(const kind of"
            + " ['Photo','Collage','Video'])Studio.delete('tab'+kind);modal.close();settings()");
    assertEquals("true", js("!modal.querySelector('[name=size],[name=resolution]')"));
    js("modal.close()");
  }

  void snapshot(String name) throws Exception {
    if (!"yes".equals(InstrumentationRegistry.getArguments().getString("screens"))) return;
    Thread.sleep(450);
    Bitmap b =
        Bitmap.createBitmap(
            activity.web.getWidth() / 3, activity.web.getHeight() / 3, Bitmap.Config.ARGB_8888);
    var copied = new java.util.concurrent.CompletableFuture<Integer>();
    android.view.PixelCopy.request(
        activity.getWindow(),
        b,
        copied::complete,
        new android.os.Handler(android.os.Looper.getMainLooper()));
    assertEquals(0, copied.get(4, java.util.concurrent.TimeUnit.SECONDS).intValue());
    try (FileOutputStream out =
        new FileOutputStream(new File(activity.getCacheDir(), name + ".png"))) {
      b.compress(Bitmap.CompressFormat.PNG, 100, out);
    }
    Thread.sleep(1200);
  }

  String js(String code) throws Exception {
    var latch = new java.util.concurrent.CountDownLatch(1);
    String[] result = new String[1];
    activity.runOnUiThread(
        () ->
            activity.web.evaluateJavascript(
                code,
                value -> {
                  result[0] = value;
                  latch.countDown();
                }));
    assertTrue(latch.await(5, java.util.concurrent.TimeUnit.SECONDS));
    return result[0];
  }

  void waitFor(String condition) throws Exception {
    for (int i = 0; i < 300; i++) {
      if ("true".equals(js(condition))) return;
      Thread.sleep(100);
    }
    fail(
        condition
            + " failed. "
            + js(
                "[clock,selected,playback?.player.paused,$('video')?.readyState,notice.textContent,current()?.x,document.body.innerText]"));
  }

  @Test
  public void portrait() throws Exception {
    try (InputStream in =
            InstrumentationRegistry.getInstrumentation()
                .getContext()
                .getAssets()
                .open("portrait.jpg");
        Person person = new Person(activity)) {
      Bitmap b = BitmapFactory.decodeStream(in);
      byte[] mask = person.mask(b, 0).clone();
      int high = 0, low = 0;
      for (byte a : mask) {
        if ((a & 255) > 210) high++;
        if ((a & 255) < 40) low++;
      }
      assertTrue("Foreground pixels " + high, high > 3000);
      assertTrue("Background pixels " + low, low > 3000);
      assertTrue((mask[128 * 256 + 128] & 255) > 160);
      assertTrue((mask[0] & 255) < 80);
      assertArrayEquals(mask, person.mask(b, .25));
      byte[] detailed = person.videoMask(b, 0);
      assertEquals(512 * 512, detailed.length);
      assertTrue((detailed[256 * 512 + 256] & 255) > 160);
    }
  }

  @Test
  public void backgroundUi() throws Exception {
    File f = new File(activity.getCacheDir(), "subject.jpg");
    try (InputStream in =
            InstrumentationRegistry.getInstrumentation()
                .getContext()
                .getAssets()
                .open("portrait.jpg");
        FileOutputStream out = new FileOutputStream(f)) {
      out.write(Enhance.read(in));
    }
    JSONObject item = activity.register(Uri.fromFile(f), "image");
    waitFor("typeof create==='function'");
    js("create('Photo',[" + item + "])");
    waitFor("!!$('canvas').dataset.ready");
    snapshot("photo");
    touch(".compare", 0);
    try {
      waitFor("!!$('.beforeImage')");
    } finally {
      touch(".compare", 1);
    }
    waitFor("!$('.beforeImage')");
    js(
        "openTool('Person');[...$('.tools').querySelectorAll('button')].find(b=>b.textContent==='Remove"
            + " BG').click()");
    waitFor(
        "modal.open && modal.textContent.includes('Background removed') && project.transparent &&"
            + " !!current().mask");
    waitFor("!drawing && !scheduled");
    assertEquals(
        "true",
        js(
            "(()=>{const"
                + " c=$('canvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let"
                + " count=0;for(let i=3;i<d.length;i+=4)if(d[i]>5&&d[i]<250)count++;return"
                + " count>250})()"));
    js("modal.close()");
    snapshot("cutout");
    js("modal.close();cutout(current(),'green')");
    assertEquals(
        "true",
        js(
            "modal.open && modal.textContent.includes('Green screen created') &&"
                + " project.bg==='#00ff00' && !project.transparent"));
    js("modal.close();Studio.delete(project.id);home()");
  }

  @Test
  public void enhancement() throws Exception {
    var ctx = InstrumentationRegistry.getInstrumentation().getContext();
    Enhance engine = new Enhance(activity);
    try (InputStream stream = ctx.getAssets().open("portrait.jpg")) {
      Bitmap src = BitmapFactory.decodeStream(stream);
      byte[] mask = engine.objects(src, 15);
      assertEquals(255, mask[128 * 256 + 128] & 255);
      assertEquals(0, mask[0] & 255);
      Bitmap small = Bitmap.createScaledBitmap(src, 240, 160, true);
      Bitmap large = engine.restore(small);
      assertEquals(720, large.getWidth());
      assertEquals(480, large.getHeight());
      assertTrue(Color.red(large.getPixel(360, 240)) > 0);
    }
  }

  @Test
  public void inpaint() throws Exception {
    var ctx = InstrumentationRegistry.getInstrumentation().getContext();
    File tmp = new File(activity.getCacheDir(), "test.tflite");
    org.junit.Assume.assumeTrue(
        java.util.Arrays.asList(ctx.getAssets().list("")).contains("migan.tflite"));
    try (InputStream stream = ctx.getAssets().open("migan.tflite");
        FileOutputStream out = new FileOutputStream(tmp)) {
      out.write(Enhance.read(stream));
    }
    Enhance engine = new Enhance(activity);
    engine.install(Uri.fromFile(tmp));
    Bitmap image = Bitmap.createBitmap(512, 512, Bitmap.Config.ARGB_8888);
    image.eraseColor(Color.WHITE);
    byte[] selection = new byte[512 * 512];
    for (int j = 230; j < 280; j++)
      for (int i = 230; i < 280; i++) {
        image.setPixel(i, j, Color.BLACK);
        selection[j * 512 + i] = (byte) 255;
      }
    Bitmap result = engine.repair(image, android.util.Base64.encodeToString(selection, 2));
    assertEquals(Color.WHITE, result.getPixel(0, 0));
    assertTrue(Color.red(result.getPixel(256, 256)) > 120);
  }

  @Test
  public void photo() throws Exception {
    waitFor("typeof create==='function'");
    File file = new File(activity.getCacheDir(), "luma-source.png");
    Bitmap bitmap = Bitmap.createBitmap(300, 200, Bitmap.Config.ARGB_8888);
    bitmap.eraseColor(Color.RED);
    try (FileOutputStream out = new FileOutputStream(file)) {
      bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
    }
    JSONObject item = activity.register(Uri.fromFile(file), "image");
    js("create('Photo',[" + item + "])");
    assertEquals(
        "true", js("$('.tools').hidden && document.querySelectorAll('.tabs svg').length>=9"));
    js("$('.tabs button').click()");
    assertEquals(
        "true", js("!$('.tools').hidden && $('.panelTitle').textContent.includes('Crop')"));
    js("openTool('')");
    waitFor("!!document.querySelector('canvas')?.dataset.ready");
    assertEquals("255", js("$('canvas').getContext('2d').getImageData(30,30,1,1).data[0]"));
    dragHeld("current().x>.6 && $('canvas').getContext('2d').getImageData(30,30,1,1).data[1]>245");
    js("restore(undo,redo);openTool('Draw');ink='#00ff00'");
    dragHeld(
        "current().type==='ink' &&"
            + " $('canvas').getContext('2d').getImageData(510,300,1,1).data[1]>150");
    js("restore(undo,redo);openTool('')");
    js("change(()=>current().hsl={0:{h:120,s:0,l:0}})");
    waitFor("$('canvas').getContext('2d').getImageData(30,30,1,1).data[1]>200");
    js("restore(undo,redo);change(()=>current().saturation=-100)");
    waitFor("$('canvas').getContext('2d').getImageData(30,30,1,1).data[1]>40");
    js("restore(undo,redo)");
    assertEquals("true", js("!current().saturation"));
    js("restore(redo,undo);save();openProject(JSON.parse(Studio.load(project.id)))");
    assertEquals("-100", js("current().saturation"));
    for (String format : new String[] {"jpg", "png"}) {
      js("prefs.format='" + format + "';prefs.size=600;exportMenu()");
      assertEquals("true", js("$('select[name=size]').value==='screen'"));
      if (format.equals("png"))
        js(
            "var photoSize=$('select[name=size]');photoSize.value='custom';photoSize.onchange();$('input[name=w]').value=600;$('input[name=h]').value=400");
      else snapshot("photoExport");
      js("$('form').requestSubmit()");
      waitFor("!busy && notice.textContent.startsWith('Saved to')");
      String name = js("notice.textContent.split('/').pop()").replace("\"", "");
      var resolver = activity.getContentResolver();
      var collection = android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
      try (var cursor =
          resolver.query(
              collection,
              new String[] {"_id"},
              "_display_name=? AND relative_path=? AND owner_package_name=?",
              new String[] {name, "Pictures/Luma Studio/", activity.getPackageName()},
              null)) {
        assertTrue(cursor.moveToFirst());
        var uri = android.content.ContentUris.withAppendedId(collection, cursor.getLong(0));
        try (InputStream in = resolver.openInputStream(uri)) {
          Bitmap result = BitmapFactory.decodeStream(in);
          int[] screen = screenOutput(1.5, false);
          assertEquals(format.equals("png") ? 600 : screen[0], result.getWidth());
          assertEquals(format.equals("png") ? 400 : screen[1], result.getHeight());
          assertTrue(Color.green(result.getPixel(50, 50)) > 40);
        } finally {
          resolver.delete(uri, null, null);
        }
      }
    }
    File sample = new File(activity.getCacheDir(), "collision.jpg");
    try (FileOutputStream out = new FileOutputStream(sample)) {
      bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out);
    }
    String stem = "LumaCollision" + System.nanoTime();
    String first = activity.publish(sample, stem, "jpg");
    String second = activity.publish(sample, stem, "jpg");
    assertTrue(second, second.endsWith("_2.jpg"));
    for (String path : new String[] {first, second})
      activity
          .getContentResolver()
          .delete(
              android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
              "relative_path=? AND _display_name=? AND owner_package_name=?",
              new String[] {
                "Pictures/Luma Studio/", new File(path).getName(), activity.getPackageName()
              });
    js("Studio.delete(project.id);home();create('Collage',[" + item + "," + item + "])");
    waitFor("!!$('canvas').dataset.ready");
    assertEquals("0.5", js("project.layers[0].w"));
    js("Studio.delete(project.id);home()");
    for (String palette : new String[] {"sage", "ocean", "lavender"}) {
      js("prefs.theme='" + palette + "';home()");
      assertEquals(
          js("[document.body.className,prefs.theme,main.scrollWidth,main.clientWidth,innerWidth]"),
          "true",
          js(
              "document.body.className===prefs.theme&&main.scrollWidth<=main.clientWidth&&main.clientWidth<=innerWidth+1"));
    }
  }

  @Test
  public void hardwareAvc() throws Exception {
    checkEncoder("h264_mediacodec");
  }

  @Test
  public void hardwareHevc() throws Exception {
    checkEncoder("hevc_mediacodec");
  }

  private void checkEncoder(String name) throws Exception {
    checkEncoder(name, 1280, 720, 5);
  }

  @Test
  public void h264_1440p() throws Exception {
    checkEncoder("h264_mediacodec", 2560, 1440, 24);
  }

  @Test
  public void hevc_1440p() throws Exception {
    checkEncoder("hevc_mediacodec", 2560, 1440, 24);
  }

  @Test
  public void h264_2160p() throws Exception {
    checkEncoder("h264_mediacodec", 3840, 2160, 48);
  }

  @Test
  public void hevc_2160p() throws Exception {
    checkEncoder("hevc_mediacodec", 3840, 2160, 48);
  }

  private void checkEncoder(String name, int width, int height, int mbps) throws Exception {
    android.util.Log.i("LumaProbe", name + " " + width + "x" + height);
    File f = new File(activity.getCacheDir(), name + ".mp4");
    var session =
        FFmpegKit.executeWithArguments(
            new String[] {
              "-y",
              "-loglevel",
              "error",
              "-f",
              "lavfi",
              "-i",
              "testsrc2=s=" + width + "x" + height + ":r=30:d=1",
              "-pix_fmt",
              "nv12",
              "-c:v",
              name,
              "-b:v",
              String.valueOf(mbps * 1000000),
              f.getPath()
            });
    assertTrue(session.getAllLogsAsString(), ReturnCode.isSuccess(session.getReturnCode()));
    try (MediaMetadataRetriever reader = new MediaMetadataRetriever()) {
      reader.setDataSource(f.getPath());
      assertEquals("" + height, reader.extractMetadata(19));
      assertEquals("" + width, reader.extractMetadata(18));
      assertTrue(Long.parseLong(reader.extractMetadata(9)) >= 900);
      assertNotNull(reader.getFrameAtTime(100000));
    } finally {
      f.delete();
    }
  }

  @Test
  public void library() throws Exception {
    Bitmap image = Bitmap.createBitmap(120, 100, Bitmap.Config.ARGB_8888);
    File file = File.createTempFile("enhanced", ".png", activity.getFilesDir());
    try (OutputStream out = new FileOutputStream(file)) {
      image.compress(Bitmap.CompressFormat.PNG, 100, out);
    }
    JSONObject item = activity.register(Uri.fromFile(file), "image");
    JSONObject p =
        new JSONObject()
            .put("name", "Test")
            .put("id", "one")
            .put("kind", "Photo")
            .put("layers", new JSONArray().put(item));
    assertEquals("", activity.bridge.save(p.toString(), ""));
    p.put("id", "two");
    assertEquals("", activity.bridge.save(p.toString(), ""));
    activity.bridge.delete("one");
    assertTrue(file.exists());
    activity.bridge.delete("two");
    assertFalse(file.exists());
  }

  @Test
  public void media() throws Exception {
    File f = new File(activity.getCacheDir(), "sample.mp4");
    var session =
        FFmpegKit.executeWithArguments(
            new String[] {
              "-y",
              "-f",
              "lavfi",
              "-i",
              "testsrc2=s=320x240:r=24:d=1",
              "-f",
              "lavfi",
              "-i",
              "sine=frequency=440:duration=1",
              "-c:v",
              "libopenh264",
              "-c:a",
              "aac",
              f.getPath()
            });
    assertTrue(session.getAllLogsAsString(), ReturnCode.isSuccess(session.getReturnCode()));
    JSONObject clip = activity.register(Uri.fromFile(f), "video");
    clip.put("end", 800).put("key", true);
    JSONObject next =
        new JSONObject(clip.toString())
            .put("key", false)
            .put("transition", "fade")
            .put("transitionTime", .2);
    JSONObject project =
        new JSONObject()
            .put("clips", new JSONArray().put(clip).put(next))
            .put(
                "tracks",
                new JSONArray()
                    .put(new JSONObject(next.toString()).put("type", "audio").put("offset", 100)))
            .put("output", new JSONObject().put("w", 320).put("h", 240).put("fps", 24))
            .put("bg", "#000000");
    waitFor("typeof create==='function'");
    js("create('Video',[" + clip + "," + next + "])");
    waitFor("!!$('canvas').dataset.ready&&innerWidth>innerHeight");
    waitFor("!!$('.film img')?.naturalWidth && !!$('.wheel')");
    snapshot("film");
    js(
        "var initialEdit=clone(project);project.clips.forEach(c=>{c.key=false;c.transition='cut'});clock=0;refresh();$('.playToggle').click()");
    waitFor("clock>850 && selected===1");
    js("$('.playToggle').click()");
    assertEquals("true", js("$('video').paused && clock>800"));
    js("openProject(initialEdit)");
    JSONArray grip =
        new JSONArray(
            js(
                "(()=>{let r=$('.grip.out').getBoundingClientRect();return"
                    + " [(r.left+r.width/2)*devicePixelRatio,(r.top+r.height/2)*devicePixelRatio]})()"));
    float gx = (float) grip.getDouble(0), gy = (float) grip.getDouble(1);
    gesture(gx, gy, -150);
    waitFor("project.clips[0].end<800 && project.clips[0].end>=80");
    js("restore(undo,redo)");
    assertEquals("800", js("project.clips[0].end"));
    js("openTool('Clips')");
    snapshot("tools");
    js("openTool('Menu')");
    touch(".ruler", 0);
    touch(".ruler", 1);
    waitFor("selected===1 && clock>500");
    js("$('.track button').click()");
    js(
        "project.clips[0].key=false;openTool('Person');[...$('.tools').querySelectorAll('button')].find(b=>b.textContent==='Green"
            + " screen').click()");
    waitFor("modal.open && modal.textContent.includes('Green screen created') && !busy");
    js("modal.close()");
    waitFor("playback && !playback.player.paused && clock>220");
    js("document.querySelector('.transport [aria-label=Cut]').click()");
    assertEquals("3", js("project.clips.length"));
    assertEquals("true", js("Math.abs(project.clips[0].end-clock)<3"));
    js("restore(undo,redo);clock=0;draw();openTool('Menu')");
    assertEquals("3", js("document.querySelectorAll('.insert').length"));
    js(
        "document.querySelectorAll('.insert')[1].click();modal.close();receive('picked',JSON.stringify([{...project.clips[0],name:'Inserted'}]))");
    assertEquals(
        "true",
        js(
            "selected===1&&project.clips[1].name==='Inserted'&&$('.clipLabel').textContent.includes('Inserted')"));
    js("restore(undo,redo);$('.track button').click()");
    js(
        "clock=400;[...document.querySelectorAll('button')].find(b=>b.textContent==='Split').click()");
    assertEquals("3", js("project.clips.length"));
    js("restore(undo,redo);save();openProject(JSON.parse(Studio.load(project.id)))");
    assertEquals("2", js("project.clips.length"));
    js("Studio.waveform(project.clips[0].id)");
    waitFor("project.clips[0].peaks?.some(v=>v>0)");
    js("liveClip(current())");
    waitFor("$('video').readyState>=2||!!$('video').error");
    assertEquals("null", js("$('video').error?.message??null"));
    js("$('video').muted=true;$('video').play()");
    waitFor("!!document.querySelector('canvas.live')?.dataset.rendered");
    js("draw()");
    new Movie(activity).run(project, true);
    waitFor("$('video').readyState>=2 || $('video').error!==null");
    assertEquals("null", js("$('video').error?.message??null"));
    try (MediaMetadataRetriever m = new MediaMetadataRetriever()) {
      m.setDataSource(activity.preview.getPath());
      assertEquals("yes", m.extractMetadata(16));
      assertEquals("320", m.extractMetadata(18));
      assertEquals(1400, Long.parseLong(m.extractMetadata(9)), 110);
      assertNotNull(m.getFrameAtTime(800000));
    }
    js(
        "project.clips[0].speed=.8;project.clips[0].rampEnd=1.3;project.clips[1].transition='spin';project.tracks.push({keys:[{t:0,x:-.2,y:0},{t:1,x:.2,y:.2}],type:'text',text:'Studio',name:'Studio',size:10,scale:1,x:0,y:0,offset:0,end:500,duration:1000,color:'#ffffff',animate:true});project.name='LumaAutomation'+Date.now();project.ratio=16/9;exportMenu();var"
            + " sizeField=modal.querySelector('select[name=size]');");
    for (boolean screen : new boolean[] {true, false}) {
      if (!screen)
        js(
            "exportMenu();sizeField=$('select[name=size]');sizeField.value='1440';sizeField.onchange()");
      else {
        assertEquals("true", js("sizeField.value==='screen'"));
        snapshot("videoExport");
      }
      assertEquals("40", js("qualityRate(1440,60)"));
      if (!screen) assertEquals("24", js("+modal.querySelector('[name=mbps]').value"));
      js("$('form').requestSubmit()");
      waitFor("!busy && notice.textContent.startsWith('Saved to')");
      String name = js("notice.textContent.split('/').pop()").replace("\"", "");
      var resolver = activity.getContentResolver();
      var collection = android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
      try (var cursor =
          resolver.query(
              collection,
              new String[] {"_id"},
              "_display_name=? AND owner_package_name=?",
              new String[] {name, activity.getPackageName()},
              null)) {
        assertTrue(cursor.moveToFirst());
        var uri = android.content.ContentUris.withAppendedId(collection, cursor.getLong(0));
        try (MediaMetadataRetriever reader = new MediaMetadataRetriever()) {
          reader.setDataSource(activity, uri);
          int[] expected = screen ? screenOutput(16.0 / 9, true) : new int[] {2560, 1440};
          assertEquals("" + expected[1], reader.extractMetadata(19));
          assertEquals("" + expected[0], reader.extractMetadata(18));
          assertEquals("yes", reader.extractMetadata(16));
          assertNotNull(reader.getFrameAtTime(200000));
        } finally {
          resolver.delete(uri, null, null);
        }
      }
    }
    assertEquals(
        "true",
        js(
            "captionFile([{type:'text',text:'Hi',offset:500,end:1500}]).includes('00:00:00,500 -->"
                + " 00:00:02,000')"));
    assertEquals("1500", js("parseCaptions('1\\n00:00:00,500 --> 00:00:02,000\\nHello')[0].end"));
    js("Studio.delete(project.id);home()");
  }
}
