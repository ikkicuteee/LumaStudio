package studio.luma;

import android.graphics.*;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import com.arthenica.ffmpegkit.*;
import java.io.*;
import java.util.*;
import org.json.*;

final class Movie {
  final Studio app;
  final ArrayList<String> args = new ArrayList<>();
  final ArrayList<String> filters = new ArrayList<>();
  final ArrayList<File> temps = new ArrayList<>();
  int inputs, w, h, fps;
  double total;

  Movie(Studio app) {
    this.app = app;
  }

  void add(String... values) {
    Collections.addAll(args, values);
  }

  static String n(double value) {
    return String.format(Locale.US, "%.5f", value);
  }

  static double val(JSONObject c, String k) {
    return c.optDouble(k, 0);
  }

  static double speed(JSONObject c) {
    double a = c.optDouble("speed", 1), b = c.optDouble("rampEnd", a);
    return Math.abs(a - b) < .00001 ? a : (b - a) / Math.log(b / a);
  }

  static double duration(JSONObject c) {
    return (val(c, "end") - val(c, "start")) / 1000 / speed(c);
  }

  File temp(String suffix) throws IOException {
    File f = File.createTempFile("luma", suffix, app.getCacheDir());
    temps.add(f);
    return f;
  }

  int source(JSONObject c, boolean repeat) throws Exception {
    Uri uri = app.asset(c.getString("id"));
    if (repeat) add("-stream_loop", "-1");
    if (val(c, "start") > 0) add("-ss", n(val(c, "start") / 1000));
    if (c.has("end") && !repeat) add("-t", n(duration(c) * speed(c)));
    add(
        "-i",
        "file".equals(uri.getScheme())
            ? uri.getPath()
            : FFmpegKitConfig.getSafParameterForRead(app, uri));
    return inputs++;
  }

  String fit(int width, int height, boolean fill, String bg) {
    return "scale="
        + width
        + ":"
        + height
        + ":force_original_aspect_ratio="
        + (fill
            ? "increase,crop=" + width + ":" + height
            : "decrease,pad=" + width + ":" + height + ":(ow-iw)/2:(oh-ih)/2:" + bg)
        + ",setsar=1";
  }

  void check() throws IOException {
    if (app.cancelled) throw new IOException("Cancelled");
  }

  String person(JSONObject c, int index, int i, double len) throws Exception {
    File raw = temp(".gray");
    int rate = Math.min(fps, c.optInt("maskRate", 12));
    try (Person model = new Person(app);
        MediaMetadataRetriever m = new MediaMetadataRetriever();
        OutputStream out = new BufferedOutputStream(new FileOutputStream(raw))) {
      m.setDataSource(app, app.asset(c.getString("id")));
      for (int k = 0; k < Math.ceil(len * rate); k++) {
        check();
        long us = (long) (val(c, "start") * 1000 + k * 1000000d / rate);
        Bitmap b = m.getScaledFrameAtTime(us, MediaMetadataRetriever.OPTION_CLOSEST, 512, 512);
        if (b == null) throw new IOException("Could not read subject frame.");
        out.write(model.videoMask(b, c.optDouble("smooth", .2)));
        b.recycle();
        if (k % 5 == 0)
          app.event("progress", "Isolating person · " + (int) (100 * k / (len * rate)) + "%");
      }
    }
    add(
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-s",
        "512x512",
        "-r",
        "" + rate,
        "-i",
        raw.getPath());
    int mask = inputs++;
    int a = c.optInt("w"), b = c.optInt("h");
    double factor = Math.min(1, Math.max(w, h) / (double) Math.max(a, b));
    a = Math.max(2, (int) (a * factor) / 2 * 2);
    b = Math.max(2, (int) (b * factor) / 2 * 2);
    String morph = "";
    for (int k = 0; k < 2 * Math.abs(c.optInt("edge")); k++)
      morph += c.optInt("edge") > 0 ? ",dilation" : ",erosion";
    if (val(c, "feather") > 0) morph += ",gblur=sigma=" + n(2 * val(c, "feather"));
    filters.add(
        "["
            + mask
            + ":v]format=gray"
            + morph
            + ",scale="
            + a
            + ":"
            + b
            + ":flags=bicubic,fps="
            + fps
            + ",format=gbrp[m"
            + i
            + "]");
    String bg = "color=c=0x00ff00:s=" + a + "x" + b + ":r=" + fps;
    if (c.has("back")) {
      int j = source(c.getJSONObject("back"), true);
      bg = "[" + j + ":v]" + fit(a, b, true, "black") + ",fps=" + fps;
    }
    filters.add(bg + ",trim=duration=" + n(len) + ",setpts=PTS-STARTPTS,format=gbrp[b" + i + "]");
    filters.add(
        "["
            + index
            + ":v]scale="
            + a
            + ":"
            + b
            + ",fps="
            + fps
            + ",format=gbrp"
            + (val(c, "spill") > 0 ? ",despill=type=green:mix=" + n(val(c, "spill")) : "")
            + "[f"
            + i
            + "]");
    filters.add("[b" + i + "][f" + i + "][m" + i + "]maskedmerge[key" + i + "]");
    return "[key" + i + "]";
  }

  // Integrate the inverse of the rate over source time. The audio tempo
  // controller samples this same curve at 40 ms intervals before time stretching.
  String timing(JSONObject c) {
    double a = c.optDouble("speed", 1), b = c.optDouble("rampEnd", a);
    if (Math.abs(a - b) < .00001) return "setpts=(PTS-STARTPTS)/" + n(a);
    double k = (b - a) / (duration(c) * speed(c));
    return "setpts=log(1+(PTS-STARTPTS)*TB*("
        + Double.toString(k / a)
        + "))/("
        + Double.toString(k)
        + "*TB)";
  }

  String tempo(JSONObject c) {
    double a = c.optDouble("speed", 1), b = c.optDouble("rampEnd", a);
    if (Math.abs(a - b) < .00001) return ",atempo=" + n(a);
    double len = duration(c) * speed(c);
    StringJoiner changes = new StringJoiner(";");
    int steps = Math.min(1200, Math.max(1, (int) Math.ceil(len / .04)));
    for (int j = 0; j < steps; j++)
      changes.add(n(len * j / steps) + " atempo tempo " + n(a + (b - a) * (j + .5) / steps));
    return ",asendcmd=c='" + changes + "',atempo=" + n(a);
  }

  String position(JSONObject c, String axis, int size, double offset) {
    JSONArray keys = c.optJSONArray("keys");
    double initial = val(c, axis);
    if (keys == null || keys.length() == 0) return n(initial * size);
    StringBuilder formula = new StringBuilder();
    double lastTime = 0;
    for (int k = 0; k < keys.length(); k++) {
      JSONObject key = keys.optJSONObject(k);
      double t = val(key, "t") * duration(c), next = val(key, axis);
      if (t > lastTime)
        formula
            .append("+(")
            .append(n((next - initial) * size))
            .append(")*clip((t-")
            .append(n(offset + lastTime))
            .append(")/")
            .append(n(t - lastTime))
            .append(",0,1)");

      initial = next;
      lastTime = t;
    }
    double first =
        keys.optJSONObject(0).optDouble("t") == 0
            ? keys.optJSONObject(0).optDouble(axis)
            : val(c, axis);
    return "'" + n(first * size) + formula + "'";
  }

  String audio(JSONObject c, int idx, String label, boolean silence) {
    double d = duration(c);
    String src =
        silence
            ? "anullsrc=r=44100:cl=stereo,atrim=duration=" + n(d)
            : "["
                + idx
                + ":a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo"
                + (c.optBoolean("reverse") ? ",areverse" : "")
                + tempo(c)
                + ",volume="
                + n(c.optDouble("volume", 1))
                + (c.optBoolean("clean") ? ",afftdn" : "")
                + ",apad,atrim=duration="
                + n(d);
    double fade = Math.min(d / 2, val(c, "audioFade"));
    if (fade > 0)
      src += ",afade=t=in:d=" + n(fade) + ",afade=t=out:st=" + n(d - fade) + ":d=" + n(fade);
    if (c.optInt("offset") > 0) src += ",adelay=" + c.optInt("offset") + ":all=1";
    filters.add(src + ",asetpts=PTS-STARTPTS[" + label + "]");
    return "[" + label + "]";
  }

  String video(JSONObject c, int i, int width, int height, String bg, boolean fill)
      throws Exception {
    int idx = source(c, false);
    double len = duration(c);
    String src = c.optBoolean("key") ? person(c, idx, i, len * speed(c)) : "[" + idx + ":v]";
    String chain = src + (c.optBoolean("reverse") ? "reverse," : "") + timing(c);
    for (int k = 0; k < c.optInt("rotation") / 90; k++) chain += ",transpose=clock";
    if (val(c, "crop") > 0)
      chain += ",crop=iw*" + n(1 - val(c, "crop")) + ":ih*" + n(1 - val(c, "crop"));
    chain += "," + fit(width, height, fill, bg) + ",fps=" + fps + ",format=yuv420p,settb=AVTB";
    chain +=
        ",eq=brightness="
            + n(val(c, "brightness"))
            + ":contrast="
            + n(1 + val(c, "contrast"))
            + ":saturation="
            + n(1 + val(c, "sat"));
    if (val(c, "exposure") != 0) chain += ",exposure=exposure=" + n(val(c, "exposure"));
    if (val(c, "warmth") != 0 || val(c, "tint") != 0)
      chain +=
          ",colorbalance=rm="
              + n(val(c, "warmth"))
              + ":bm="
              + n(-val(c, "warmth"))
              + ":gm="
              + n(-val(c, "tint"));
    if (val(c, "blur") > 0) chain += ",gblur=sigma=" + n(val(c, "blur"));
    if (val(c, "sharp") > 0) chain += ",unsharp=5:5:" + n(val(c, "sharp"));
    if (c.optBoolean("stabilize")) chain += ",deshake";
    if (c.optBoolean("glitch")) chain += ",rgbashift=rh=8:bh=-8";
    double fade = Math.min(len / 2, val(c, "fade"));
    if (fade > 0)
      chain +=
          ",fade=in:0:"
              + Math.max(1, (int) (fade * fps))
              + ",fade=t=out:st="
              + n(len - fade)
              + ":d="
              + n(fade);
    filters.add(
        chain + ",trim=duration=" + n(len) + ",setpts=PTS-STARTPTS,format=yuv420p[v" + i + "]");
    if (i < 1000) audio(c, idx, "a" + i, !c.optBoolean("audio"));
    return "[v" + i + "]";
  }

  void run(JSONObject p, boolean proxy) throws Exception {
    try {
      JSONArray clips = p.getJSONArray("clips");
      JSONObject opts = p.getJSONObject("output");
      w = opts.getInt("w");
      h = opts.getInt("h");
      fps = opts.getInt("fps");
      if (proxy) {
        double s = Math.min(1, 640d / Math.max(w, h));
        w = (int) (w * s) / 2 * 2;
        h = (int) (h * s) / 2 * 2;
        fps = 24;
      }
      int bitrate = proxy ? 1500000 : opts.getInt("mbps") * 1000000;
      if (clips.length() == 0) throw new IOException("Add a video first.");
      double estimate = 0;
      for (int i = 0; i < clips.length(); i++) estimate += duration(clips.getJSONObject(i));
      if (app.getCacheDir().getUsableSpace() < estimate * bitrate / 8 * 2 + 16000000)
        throw new IOException("Free more space before rendering.");
      add("-y", "-hide_banner", "-loglevel", "error", "-filter_complex_threads", "2");
      String v = "", a = "", bg = p.getString("bg").replace("#", "0x");
      for (int i = 0; i < clips.length(); i++) {
        check();
        JSONObject c = clips.getJSONObject(i);
        String next = video(c, i, w, h, bg, p.optBoolean("fill"));
        double d = duration(c);
        if (i == 0) {
          v = next;
          a = "[a0]";
          total = d;
          continue;
        }
        String transition = c.optString("transition", "cut");
        double fade =
            transition.equals("cut")
                ? 0
                : Math.min(
                    val(c, "transitionTime"),
                    Math.min(d, duration(clips.getJSONObject(i - 1))) / 2);
        if (fade > 0) {
          if (transition.equals("spin")) {
            filters.add(
                next
                    + "rotate='2*PI*min(t/"
                    + n(fade)
                    + ",1)':fillcolor=black,format=yuv420p[spin"
                    + i
                    + "]");
            next = "[spin" + i + "]";
            transition = "fade";
          }
          filters.add(
              v
                  + next
                  + "xfade=transition="
                  + transition
                  + ":duration="
                  + n(fade)
                  + ":offset="
                  + n(total - fade)
                  + "[join"
                  + i
                  + "]");
          filters.add(a + "[a" + i + "]acrossfade=d=" + n(fade) + "[sound" + i + "]");
        } else {
          filters.add(v + next + "concat=n=2:v=1:a=0[join" + i + "]");
          filters.add(a + "[a" + i + "]concat=n=2:v=0:a=1[sound" + i + "]");
        }
        total += d - fade;
        v = "[join" + i + "]";
        a = "[sound" + i + "]";
      }
      JSONArray tracks = p.getJSONArray("tracks");
      for (int i = 0; i < tracks.length(); i++) {
        JSONObject c = tracks.getJSONObject(i);
        if (c.getString("type").equals("audio")) {
          String voice = audio(c, source(c, false), "music" + i, false);
          filters.add(a + voice + "amix=inputs=2:duration=first:normalize=0[mix" + i + "]");
          a = "[mix" + i + "]";
        } else {
          int width = Math.max(2, (int) (w * val(c, "scale")) / 2 * 2),
              height = Math.max(2, (int) (h * val(c, "scale")) / 2 * 2);
          String layer;
          if (c.getString("type").equals("video"))
            layer = video(c, 1000 + i, width, height, bg, false);
          else {
            File graphic = temp(".png");
            try (FileOutputStream out = new FileOutputStream(graphic)) {
              out.write(android.util.Base64.decode(c.getString("graphic"), 0));
            }
            add("-loop", "1", "-t", n(duration(c)), "-i", graphic.getPath());
            layer = "[" + (inputs++) + ":v]";
          }
          double start = val(c, "offset") / 1000;
          filters.add(
              layer
                  + "scale="
                  + width
                  + ":"
                  + height
                  + ",format=rgba,colorchannelmixer=aa="
                  + n(c.optDouble("opacity", 1))
                  + (c.optBoolean("animate") ? ",fade=t=in:d=0.5:alpha=1" : "")
                  + ",setpts=PTS-STARTPTS+"
                  + n(start)
                  + "/TB[layer"
                  + i
                  + "]");
          filters.add(
              v
                  + "[layer"
                  + i
                  + "]overlay=x="
                  + position(c, "x", w, start)
                  + ":y="
                  + position(c, "y", h, start)
                  + ":eof_action=pass:enable='between(t,"
                  + n(start)
                  + ","
                  + n(start + duration(c))
                  + ")'[composite"
                  + i
                  + "]");
          v = "[composite" + i + "]";
        }
      }
      File file = temp(".mp4");
      boolean hevc = !proxy && opts.optBoolean("hevc");
      String encoder =
          hevc
              ? "hevc_mediacodec"
              : opts.optBoolean("hardware") ? "h264_mediacodec" : "libopenh264";
      add(
          "-filter_complex",
          String.join(";", filters),
          "-map",
          v,
          "-map",
          a,
          "-c:v",
          encoder,
          "-pix_fmt",
          encoder.startsWith("lib") ? "yuv420p" : "nv12",
          "-b:v",
          "" + bitrate,
          "-r",
          "" + fps,
          "-c:a",
          "aac",
          "-b:a",
          "160k",
          "-t",
          n(total),
          "-movflags",
          "+faststart",
          file.getPath());
      check();
      app.event("progress", "Encoding video…");
      FFmpegKitConfig.enableStatisticsCallback(
          stat ->
              app.event(
                  "progress",
                  "Encoding · " + Math.min(99, (int) (stat.getTime() / 10 / total)) + "%"));
      FFmpegSession session = FFmpegKit.executeWithArguments(args.toArray(new String[0]));
      check();
      if (!ReturnCode.isSuccess(session.getReturnCode())) {
        String msg = session.getAllLogsAsString();
        throw new IOException("Encoder failed. " + msg.substring(Math.max(0, msg.length() - 450)));
      }
      if (proxy) {
        if (app.preview != null) app.preview.delete();
        app.preview = file;
        temps.remove(file);
        app.event("preview", "ok");
      } else app.event("saved", app.publish(file, p.getString("name"), "mp4"));
    } finally {
      FFmpegKitConfig.enableStatisticsCallback(null);
      for (File f : temps) f.delete();
    }
  }
}
