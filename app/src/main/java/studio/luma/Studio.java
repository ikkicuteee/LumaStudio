package studio.luma;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.database.*;
import android.database.sqlite.*;
import android.graphics.*;
import android.media.*;
import android.net.Uri;
import android.os.*;
import android.provider.*;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class Studio extends Activity {
  static final String ORIGIN = "https://studio.invalid/";
  WebView web;
  SQLiteDatabase db;
  String pending;
  MediaRecorder recorder;
  File voice;
  final ExecutorService tasks = Executors.newSingleThreadExecutor();
  final Bridge bridge = new Bridge();
  volatile boolean busy, cancelled;
  volatile File preview;

  public void onCreate(Bundle b) {
    super.onCreate(b);
    db = openOrCreateDatabase("library", 0, null);
    db.execSQL(
        "CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, name TEXT, kind TEXT, doc TEXT,"
            + " thumb TEXT, modified INTEGER)");
    db.execSQL("CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, uri TEXT UNIQUE)");
    if (b == null) collectUnused();
    pending = b == null ? null : b.getString("pending");
    web = new WebView(this);
    // WebView paints through its own padding. Size its parent around system bars.
    android.widget.FrameLayout safe = new android.widget.FrameLayout(this);
    safe.setBackgroundColor(0xff101116);
    safe.addView(web);
    safe.setOnApplyWindowInsetsListener(
        (v, i) -> {
          v.setPadding(
              i.getSystemWindowInsetLeft(),
              i.getSystemWindowInsetTop(),
              i.getSystemWindowInsetRight(),
              i.getSystemWindowInsetBottom());
          return i;
        });
    setContentView(safe);
    WebSettings settings = web.getSettings();
    settings.setJavaScriptEnabled(true);
    // Only packaged UI runs here. Play must survive async renders and source changes.
    settings.setMediaPlaybackRequiresUserGesture(false);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    web.setWebChromeClient(new WebChromeClient());
    web.addJavascriptInterface(bridge, "Studio");
    web.setWebViewClient(
        new WebViewClient() {
          public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return true;
          }

          public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            try {
              Uri uri = r.getUrl();
              if (!uri.toString().startsWith(ORIGIN)) throw new IOException();
              String path = uri.getLastPathSegment();
              if (path.equals("index.html")
                  || path.equals("studio.js")
                  || path.equals("pixels.js")
                  || path.equals("style.css"))
                return new WebResourceResponse(
                    path.endsWith("js")
                        ? "application/javascript"
                        : path.endsWith("css") ? "text/css" : "text/html",
                    "utf-8",
                    getAssets().open(path));
              if (path.equals("preview.mp4")) return videoResponse(r);
              if (path.equals("font"))
                return new WebResourceResponse(
                    "font/ttf",
                    null,
                    getContentResolver().openInputStream(asset(uri.getQueryParameter("id"))));
              if (path.equals("media")) {
                Bitmap image =
                    frame(
                        uri.getQueryParameter("id"),
                        Integer.parseInt(uri.getQueryParameter("size")),
                        Long.parseLong(uri.getQueryParameter("time")));
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                image.compress(Bitmap.CompressFormat.PNG, 100, bytes);
                image.recycle();
                return new WebResourceResponse(
                    "image/png", null, new ByteArrayInputStream(bytes.toByteArray()));
              }
            } catch (Exception e) {
              android.util.Log.w("Luma", "Asset unavailable", e);
            }
            return new WebResourceResponse("text/plain", "utf-8", null);
          }
        });
    web.loadUrl(ORIGIN + "index.html");
  }

  WebResourceResponse videoResponse(WebResourceRequest r) throws IOException {
    String id = r.getUrl().getQueryParameter("source");
    FileInputStream stream;
    long len;
    if (id == null) {
      stream = new FileInputStream(preview);
      len = preview.length();
    } else {
      Uri uri = asset(id);
      if ("file".equals(uri.getScheme())) stream = new FileInputStream(uri.getPath());
      else
        stream =
            new ParcelFileDescriptor.AutoCloseInputStream(
                getContentResolver().openFileDescriptor(uri, "r"));
      len = stream.getChannel().size();
      if (len <= 0) {
        stream.close();
        throw new IOException("Provider does not support seeking.");
      }
    }
    String range = r.getRequestHeaders().get("Range");
    if (range == null) range = r.getRequestHeaders().get("range");
    long start = range == null ? 0 : Long.parseLong(range.substring(6).split("-")[0]);
    stream.getChannel().position(start);
    HashMap<String, String> h = new HashMap<>();
    h.put("Accept-Ranges", "bytes");
    h.put("Content-Length", "" + (len - start));
    if (range != null) h.put("Content-Range", "bytes " + start + "-" + (len - 1) + "/" + len);
    return new WebResourceResponse(
        "video/mp4",
        null,
        range == null ? 200 : 206,
        range == null ? "OK" : "Partial Content",
        h,
        stream);
  }

  public void onBackPressed() {
    web.evaluateJavascript("back()", null);
  }

  public void onSaveInstanceState(Bundle b) {
    super.onSaveInstanceState(b);
    b.putString("pending", pending);
  }

  void event(String kind, Object data) {
    runOnUiThread(
        () -> {
          if (!isDestroyed())
            web.evaluateJavascript(
                "receive("
                    + JSONObject.quote(kind)
                    + ","
                    + JSONObject.quote(String.valueOf(data))
                    + ")",
                null);
        });
  }

  void error(Exception e) {
    android.util.Log.e("Luma", "Operation failed", e);
    event("error", e.getMessage() == null ? e.toString() : e.getMessage());
  }

  String scalar(String sql, String key) {
    try (Cursor c = db.rawQuery(sql, new String[] {key})) {
      return c.moveToFirst() ? c.getString(0) : null;
    }
  }

  Uri asset(String id) throws IOException {
    String uri = scalar("SELECT uri FROM assets WHERE id=?", id);
    if (uri == null) throw new IOException("Source missing. Import the original again.");
    return Uri.parse(uri);
  }

  Bitmap frame(String id, int size, long ms) throws Exception {
    Uri uri = asset(id);
    if (ms >= 0) {
      try (MediaMetadataRetriever m = new MediaMetadataRetriever()) {
        m.setDataSource(this, uri);
        int w = Integer.parseInt(m.extractMetadata(18)),
            h = Integer.parseInt(m.extractMetadata(19));
        float s = Math.min(1f, size / (float) Math.max(w, h));
        Bitmap b =
            m.getScaledFrameAtTime(
                ms * 1000,
                MediaMetadataRetriever.OPTION_CLOSEST,
                Math.max(1, (int) (w * s)),
                Math.max(1, (int) (h * s)));
        if (b == null) throw new IOException("Could not decode this video frame.");
        return b;
      }
    }
    return ImageDecoder.decodeBitmap(
        ImageDecoder.createSource(getContentResolver(), uri),
        (d, info, source) -> {
          int w = info.getSize().getWidth(), h = info.getSize().getHeight();
          double s =
              Math.min(1, Math.min(size / (double) Math.max(w, h), Math.sqrt(16000000d / w / h)));
          d.setTargetSize(Math.max(1, (int) (w * s)), Math.max(1, (int) (h * s)));
          d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
        });
  }

  JSONObject register(Uri uri, String type) throws Exception {
    String id = scalar("SELECT id FROM assets WHERE uri=?", uri.toString());
    if (id == null) {
      id = UUID.randomUUID().toString();
      db.execSQL("INSERT INTO assets VALUES(?,?)", new Object[] {id, uri.toString()});
    }
    String name = uri.getLastPathSegment();
    if ("content".equals(uri.getScheme()))
      try (Cursor c =
          getContentResolver()
              .query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
        if (c != null && c.moveToFirst()) name = c.getString(0);
      }
    JSONObject x = new JSONObject().put("id", id).put("name", name).put("type", type);
    if (type.equals("video") || type.equals("audio")) {
      try (MediaMetadataRetriever m = new MediaMetadataRetriever()) {
        m.setDataSource(this, uri);
        long duration = Long.parseLong(m.extractMetadata(9));
        x.put("duration", duration)
            .put("end", duration)
            .put("audio", "yes".equals(m.extractMetadata(16)));
        if (type.equals("video")) {
          int w = Integer.parseInt(m.extractMetadata(18)),
              h = Integer.parseInt(m.extractMetadata(19));
          boolean flip = Integer.parseInt(m.extractMetadata(24)) % 180 != 0;
          x.put("w", flip ? h : w).put("h", flip ? w : h);
        }
      }
    } else if (type.equals("image")) {
      BitmapFactory.Options opt = new BitmapFactory.Options();
      opt.inJustDecodeBounds = true;
      try (InputStream in = getContentResolver().openInputStream(uri)) {
        BitmapFactory.decodeStream(in, null, opt);
      }
      x.put("w", opt.outWidth).put("h", opt.outHeight);
    }
    return x;
  }

  private String subtitleFile;

  protected void onActivityResult(int r, int code, Intent intent) {
    super.onActivityResult(r, code, intent);
    if (r == 41) {
      String data = subtitleFile;
      subtitleFile = null;
      if (code != RESULT_OK || intent == null) return;
      Uri uri = intent.getData();
      if (data == null || uri == null || !"content".equals(uri.getScheme())) {
        event("error", "Please export captions again.");
        return;
      }
      tasks.execute(
          () -> {
            try {
              try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
                if (stream == null) throw new IOException("Cannot write captions");
                stream.write(data.getBytes("UTF-8"));
              }
              event("message", "Captions saved");
            } catch (Exception e) {
              error(e);
            }
          });
      return;
    }
    if (code != RESULT_OK || intent == null) return;
    String type = pending;
    tasks.execute(
        () -> {
          try {
            JSONArray items = new JSONArray();
            ClipData clips = intent.getClipData();
            for (int i = 0; i < (clips == null ? 1 : clips.getItemCount()); i++) {
              Uri u = clips == null ? intent.getData() : clips.getItemAt(i).getUri();
              if (!"content".equals(u.getScheme()))
                throw new IOException("Choose a document provider.");
              if (type.equals("model")) {
                new Enhance(Studio.this).install(u);
                event("message", "Repair model installed");
                return;
              }
              if (type.equals("srt")) {
                try (InputStream in = getContentResolver().openInputStream(u)) {
                  byte[] bytes = Enhance.read(in);
                  if (bytes.length > 500000)
                    throw new IOException("Choose a smaller subtitle file.");
                  event("captions", new String(bytes, "UTF-8"));
                  return;
                }
              }
              getContentResolver()
                  .takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
              items.put(register(u, type));
            }
            event("picked", items);
          } catch (Exception e) {
            error(e);
          }
        });
  }

  void record() {
    try {
      if (recorder != null) {
        MediaRecorder current = recorder;
        recorder = null;
        try {
          current.stop();
        } finally {
          current.release();
        }
        event("picked", new JSONArray().put(register(Uri.fromFile(voice), "audio")));
        return;
      }
      if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != 0) {
        requestPermissions(new String[] {android.Manifest.permission.RECORD_AUDIO}, 5);
        return;
      }
      voice = File.createTempFile("voice", ".m4a", getFilesDir());
      recorder = new MediaRecorder();
      recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
      recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
      recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
      recorder.setOutputFile(voice);
      recorder.prepare();
      recorder.start();
      event("recording", "yes");
    } catch (Exception e) {
      if (recorder != null) recorder.release();
      recorder = null;
      error(e);
    }
  }

  public void onRequestPermissionsResult(int r, String[] permissions, int[] grants) {
    if (r == 5 && grants.length > 0 && grants[0] == 0) record();
    else event("error", "Microphone access is required to record.");
  }

  protected void onPause() {
    if (recorder != null) record();
    super.onPause();
  }

  protected void onDestroy() {
    bridge.cancel();
    tasks.shutdown();
    web.destroy();
    super.onDestroy();
  }

  synchronized String publish(File source, String stem, String ext) throws Exception {
    boolean movie = ext.equals("mp4");
    Uri collection =
        movie
            ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
    String folder = (movie ? "Movies" : "Pictures") + "/Luma Studio/";
    stem = stem.replaceAll("[^\\p{L}\\p{N}_. -]", "_");
    if (stem.length() > 75) stem = stem.substring(0, 75);
    String name = stem + "." + ext;
    for (int n = 2; ; n++) {
      try (Cursor c =
          getContentResolver()
              .query(
                  collection,
                  new String[] {"_id"},
                  "relative_path=? AND _display_name=?",
                  new String[] {folder, name},
                  null)) {
        if (c == null || !c.moveToFirst()) break;
      }
      name = stem + "_" + n + "." + ext;
    }
    ContentValues v = new ContentValues();
    v.put("_display_name", name);
    v.put("relative_path", folder);
    v.put("is_pending", 1);
    v.put("mime_type", movie ? "video/mp4" : ext.equals("png") ? "image/png" : "image/jpeg");
    Uri u = getContentResolver().insert(collection, v);
    if (u == null) throw new IOException("Cannot create export.");
    try {
      try (InputStream in = new FileInputStream(source);
          OutputStream out = getContentResolver().openOutputStream(u)) {
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) != -1) {
          if (cancelled) throw new IOException("Cancelled");
          out.write(buf, 0, n);
        }
      }
      v.clear();
      v.put("is_pending", 0);
      if (getContentResolver().update(u, v, null, null) != 1)
        throw new IOException("Cannot finalize export.");
      return folder + name;
    } catch (Exception e) {
      getContentResolver().delete(u, null, null);
      throw e;
    }
  }

  // Called at startup before any new grants or edits exist, and after library deletion.
  synchronized void collectUnused() {
    try (Cursor c =
        db.rawQuery(
            "SELECT id,uri FROM assets WHERE NOT EXISTS (SELECT 1 FROM projects WHERE"
                + " instr(doc,assets.id)>0)",
            null)) {
      while (c.moveToNext()) {
        String key = c.getString(0);
        Uri u = Uri.parse(c.getString(1));
        try {
          if ("content".equals(u.getScheme()))
            getContentResolver()
                .releasePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
          if ("file".equals(u.getScheme())) {
            File f = new File(u.getPath());
            if (getFilesDir().equals(f.getParentFile())
                && f.getName().matches("(voice.*[.]m4a|enhanced.*[.]png)")
                && f.exists()
                && !f.delete()) continue;
          }
        } catch (SecurityException ignored) {
        }
        db.delete("assets", "id=?", new String[] {key});
      }
    }
  }

  class Bridge {
    @JavascriptInterface
    public String screenPixels() {
      // Use panel pixels independently of WebView zoom, rotation and system bars.
      Display.Mode mode = getWindowManager().getDefaultDisplay().getMode();
      int w = mode.getPhysicalWidth(), h = mode.getPhysicalHeight();
      return "[" + Math.min(w, h) + "," + Math.max(w, h) + "]";
    }

    @JavascriptInterface
    public void saveCaptions(String text) {
      runOnUiThread(
          () -> {
            try {
              subtitleFile = text;
              startActivityForResult(
                  new Intent(Intent.ACTION_CREATE_DOCUMENT)
                      .addCategory(Intent.CATEGORY_OPENABLE)
                      .setType("application/x-subrip")
                      .putExtra(Intent.EXTRA_TITLE, "Captions.srt"),
                  41);
            } catch (Exception e) {
              subtitleFile = null;
              error(e);
            }
          });
    }

    @JavascriptInterface
    public boolean hasRepair() {
      return new File(getFilesDir(), "migan.tflite").exists();
    }

    @JavascriptInterface
    public void enhance(String id, String mode, String value) {
      cancelled = false;
      tasks.execute(
          () -> {
            try {
              Enhance engine = new Enhance(Studio.this);
              Bitmap src =
                  frame(id, mode.equals("restore") ? 1024 : mode.equals("select") ? 640 : 3072, -1);
              if (mode.equals("select")) {
                event(
                    "mask",
                    id
                        + ":"
                        + Base64.encodeToString(engine.objects(src, Integer.parseInt(value)), 2));
                return;
              }
              Bitmap result =
                  mode.equals("restore") ? engine.restore(src) : engine.repair(src, value);
              File f = File.createTempFile("enhanced", ".png", getFilesDir());
              try (OutputStream out = new FileOutputStream(f)) {
                if (!result.compress(Bitmap.CompressFormat.PNG, 100, out))
                  throw new IOException("Unable to save AI result.");
              }
              result.recycle();
              src.recycle();
              event("derived", register(Uri.fromFile(f), "image"));
            } catch (Exception e) {
              error(e);
            }
          });
    }

    @JavascriptInterface
    public void exit() {
      runOnUiThread(Studio.this::finish);
    }

    @JavascriptInterface
    public void gallery(String type) {
      if (Build.VERSION.SDK_INT < 33) {
        pick(type);
        return;
      }
      pending = type;
      runOnUiThread(
          () -> {
            Intent picker =
                new Intent(MediaStore.ACTION_PICK_IMAGES)
                    .setType(type + "/*")
                    .putExtra(
                        MediaStore.EXTRA_PICK_IMAGES_MAX,
                        Math.min(50, MediaStore.getPickImagesMaxLimit()));
            try {
              startActivityForResult(picker, 2);
            } catch (ActivityNotFoundException ex) {
              pick(type);
            }
          });
    }

    @JavascriptInterface
    public void waveform(String id) {
      tasks.execute(
          () -> {
            File temp = new File(getCacheDir(), "luma-audio.raw");
            try {
              Uri u = asset(id);
              String src =
                  "file".equals(u.getScheme())
                      ? u.getPath()
                      : com.arthenica.ffmpegkit.FFmpegKitConfig.getSafParameterForRead(
                          Studio.this, u);
              var session =
                  com.arthenica.ffmpegkit.FFmpegKit.executeWithArguments(
                      new String[] {
                        "-y",
                        "-loglevel",
                        "error",
                        "-i",
                        src,
                        "-vn",
                        "-ac",
                        "1",
                        "-ar",
                        "4000",
                        "-f",
                        "s16le",
                        temp.getPath()
                      });
              if (!com.arthenica.ffmpegkit.ReturnCode.isSuccess(session.getReturnCode()))
                throw new IOException("Audio waveform unavailable.");
              int[] peaks = new int[512];
              try (InputStream in = new BufferedInputStream(new FileInputStream(temp))) {
                long count = temp.length() / 2;
                for (long i = 0; i < count; i++) {
                  int sample = (short) (in.read() | (in.read() << 8));
                  int bin = (int) (i * 512 / count);
                  peaks[bin] = Math.max(peaks[bin], Math.abs(sample));
                }
              }
              event("wave", new JSONObject().put("id", id).put("peaks", new JSONArray(peaks)));
            } catch (Exception e) {
              error(e);
            } finally {
              temp.delete();
            }
          });
    }

    @JavascriptInterface
    public void pick(String type) {
      pending = type;
      runOnUiThread(
          () -> {
            Intent i =
                new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(
                        (type.equals("font") || type.equals("srt") || type.equals("model"))
                            ? "*/*"
                            : type + "/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    .addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            startActivityForResult(i, 2);
          });
    }

    @JavascriptInterface
    public void landscape(boolean video) {
      runOnUiThread(
          () ->
              setRequestedOrientation(
                  video
                      ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                      : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED));
    }

    @JavascriptInterface
    public void mic() {
      runOnUiThread(Studio.this::record);
    }

    @JavascriptInterface
    public String list() {
      JSONArray a = new JSONArray();
      try (Cursor c =
          db.rawQuery("SELECT id,name,kind,thumb FROM projects ORDER BY modified DESC", null)) {
        while (c.moveToNext())
          a.put(
              new JSONArray()
                  .put(c.getString(0))
                  .put(c.getString(1))
                  .put(c.getString(2))
                  .put(c.getString(3)));
      }
      return a.toString();
    }

    @JavascriptInterface
    public String load(String id) {
      return scalar("SELECT doc FROM projects WHERE id=?", id);
    }

    @JavascriptInterface
    public void delete(String id) {
      db.delete("projects", "id=?", new String[] {id});
      collectUnused();
    }

    @JavascriptInterface
    public String save(String json, String thumb) {
      try {
        JSONObject p = new JSONObject(json);
        db.execSQL(
            "INSERT OR REPLACE INTO projects VALUES(?,?,?,?,COALESCE(NULLIF(?,''),(SELECT thumb"
                + " FROM projects WHERE id=?)),?)",
            new Object[] {
              p.getString("id"),
              p.getString("name"),
              p.getString("kind"),
              json,
              thumb,
              p.getString("id"),
              System.currentTimeMillis()
            });
        return "";
      } catch (Exception e) {
        return e.toString();
      }
    }

    @JavascriptInterface
    public void cancel() {
      cancelled = true;
      if (busy) com.arthenica.ffmpegkit.FFmpegKit.cancel();
    }

    @JavascriptInterface
    public void clear() {
      if (!busy)
        for (File f : getCacheDir().listFiles())
          if (f.isFile() && f.getName().startsWith("luma")) f.delete();
    }

    @JavascriptInterface
    public void export(String data, String name, String ext) {
      cancelled = false;
      tasks.execute(
          () -> {
            File tmp = new File(getCacheDir(), "luma-still");
            try {
              try (OutputStream os = new FileOutputStream(tmp)) {
                os.write(Base64.decode(data, 0));
              }
              event("saved", publish(tmp, name, ext));
            } catch (Exception e) {
              error(e);
            } finally {
              tmp.delete();
            }
          });
    }

    @JavascriptInterface
    public void segment(String id) {
      tasks.execute(
          () -> {
            try (Person person = new Person(Studio.this)) {
              Bitmap b = frame(id, 512, -1);
              byte[] mask = person.mask(b, 0);
              b.recycle();
              event("mask", id + ":" + Base64.encodeToString(mask, 2));
            } catch (Exception e) {
              error(e);
            }
          });
    }

    @JavascriptInterface
    public void render(String json, boolean proxy) {
      if (busy) return;
      busy = true;
      cancelled = false;
      tasks.execute(
          () -> {
            try {
              new Movie(Studio.this).run(new JSONObject(json), proxy);
            } catch (Exception e) {
              error(e);
            } finally {
              busy = false;
            }
          });
    }
  }
}


