package studio.luma;

import ai.onnxruntime.*;
import android.graphics.*;
import android.net.Uri;
import android.util.Base64;
import java.io.*;
import java.nio.*;
import java.security.MessageDigest;
import java.util.*;
import org.tensorflow.lite.Interpreter;

final class Enhance {
  private final Studio app;

  Enhance(Studio app) {
    this.app = app;
  }

  private static ByteBuffer buffer(int n) {
    return ByteBuffer.allocateDirect(n).order(ByteOrder.nativeOrder());
  }

  void install(Uri uri) throws Exception {
    File tmp = File.createTempFile("model", ".tmp", app.getFilesDir());
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      try (InputStream in = app.getContentResolver().openInputStream(uri);
          OutputStream out = new FileOutputStream(tmp)) {
        int n, total = 0;
        byte[] buf = new byte[32768];
        while ((n = in.read(buf)) != -1) {
          total += n;
          if (total > 16312640) throw new IOException("Select the supported MI-GAN FP16 model.");
          digest.update(buf, 0, n);
          out.write(buf, 0, n);
        }
      }
      String actual =
          String.format(Locale.US, "%064x", new java.math.BigInteger(1, digest.digest()));
      if (!actual.equals("ef53f8dca69e5ce29629441128322c4d9a0a527b2a043703e0ab497f2463c25f"))
        throw new IOException("Unexpected model. See the model link in README.");
      if (!tmp.renameTo(new File(app.getFilesDir(), "migan.tflite")))
        throw new IOException("Cannot store model.");
    } finally {
      tmp.delete();
    }
  }

  byte[] objects(Bitmap src, int category) throws Exception {
    byte[] model;
    try (InputStream in = app.getAssets().open("objects.tflite")) {
      model = read(in);
    }
    ByteBuffer m = buffer(model.length);
    m.put(model).rewind();
    try (Interpreter net = new Interpreter(m, new Interpreter.Options().setNumThreads(3))) {
      int size = net.getInputTensor(0).shape()[1];
      int[] rgb = pixels(src, size);
      ByteBuffer x = buffer(net.getInputTensor(0).numBytes()),
          y = buffer(net.getOutputTensor(0).numBytes());
      for (int color : rgb)
        for (int shift = 16; shift >= 0; shift -= 8)
          x.putFloat(((color >> shift & 255) - 127.5f) / 127.5f);
      x.rewind();
      net.run(x, y);
      y.rewind();
      int[] shape = net.getOutputTensor(0).shape();
      int side = shape[1], classes = shape[3];
      byte[] result = new byte[65536], map = new byte[side * side];
      for (int i = 0; i < map.length; i++) {
        float best = -Float.MAX_VALUE;
        int label = 0;
        for (int j = 0; j < classes; j++) {
          float score = y.getFloat();
          if (score > best) {
            best = score;
            label = j;
          }
        }
        map[i] = (byte) ((category == 0 ? label != 0 : label == category) ? 255 : 0);
      }
      int count = 0;
      for (int i = 0; i < result.length; i++) {
        result[i] = map[(i / 256 * side / 256) * side + (i % 256) * side / 256];
        if (result[i] != 0) count++;
      }
      if (count == 0)
        throw new IOException("No matching object found. Choose a different category.");
      return result;
    }
  }

  static byte[] read(InputStream in) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] b = new byte[32768];
    int n;
    while ((n = in.read(b)) != -1) {
      if (out.size() + n > 32000000) throw new IOException("Input is too large");
      out.write(b, 0, n);
    }
    return out.toByteArray();
  }

  static int[] pixels(Bitmap b, int side) {
    Bitmap scaled = Bitmap.createScaledBitmap(b, side, side, true);
    int[] rgb = new int[side * side];
    scaled.getPixels(rgb, 0, side, 0, 0, side, side);
    if (scaled != b) scaled.recycle();
    return rgb;
  }

  Bitmap repair(Bitmap src, String data) throws Exception {
    File model = new File(app.getFilesDir(), "migan.tflite");
    if (!model.exists()) throw new IOException("Load migan_fp16.tflite first.");
    byte[] mask = Base64.decode(data, 0);
    int side = 512, len = side * side;
    if (mask.length != len) throw new IOException("Invalid repair selection.");
    int[] rgb = pixels(src, side);
    ByteBuffer input = buffer(len * 16), output = buffer(len * 12);
    try (Interpreter net =
        new Interpreter(model, new Interpreter.Options().setNumThreads(3).setUseXNNPACK(false))) {
      for (byte a : mask) input.putFloat(a == 0 ? .5f : -.5f);
      for (int shift = 16; shift >= 0; shift -= 8)
        for (int i = 0; i < len; i++)
          input.putFloat(mask[i] == 0 ? (rgb[i] >> shift & 255) / 127.5f - 1 : 0);
      input.rewind();
      net.run(input, output);
      for (int i = 0; i < len; i++) {
        int color = mask[i] == 0 ? 0 : 0xff000000;
        for (int j = 0; j < 3; j++)
          color |=
              Math.min(
                      255,
                      Math.max(0, Math.round((output.getFloat((i + j * len) * 4) + 1) * 127.5f)))
                  << (16 - j * 8);
        rgb[i] = color;
      }
    }
    Bitmap result = src.copy(Bitmap.Config.ARGB_8888, true);
    Bitmap patch = Bitmap.createBitmap(rgb, side, side, Bitmap.Config.ARGB_8888);
    new Canvas(result)
        .drawBitmap(
            patch,
            null,
            new Rect(0, 0, result.getWidth(), result.getHeight()),
            new Paint(Paint.FILTER_BITMAP_FLAG));
    patch.recycle();
    return result;
  }

  // Run the luminance network in overlapping tiles. Retain the source chroma.
  Bitmap restore(Bitmap source) throws Exception {
    OrtEnvironment env = OrtEnvironment.getEnvironment();
    try (InputStream in = app.getAssets().open("sr.onnx");
        OrtSession.SessionOptions opts = new OrtSession.SessionOptions()) {
      opts.setIntraOpNumThreads(3);
      try (OrtSession session = env.createSession(read(in), opts)) {
        int w = source.getWidth(), h = source.getHeight();
        Bitmap result = Bitmap.createBitmap(w * 3, h * 3, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(result);
        int[] pixels = new int[224 * 224], output = new int[672 * 672];
        float[] input = new float[pixels.length];
        Bitmap tile = Bitmap.createBitmap(224, 224, Bitmap.Config.ARGB_8888);
        Paint paint = new Paint();
        paint.setShader(new BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        for (int y = 0; y < h; y += 208)
          for (int x = 0; x < w; x += 208) {
            if (app.cancelled) throw new IOException("Cancelled");
            Matrix matrix = new Matrix();
            matrix.setTranslate(8 - x, 8 - y);
            paint.getShader().setLocalMatrix(matrix);
            new Canvas(tile).drawPaint(paint);
            tile.getPixels(pixels, 0, 224, 0, 0, 224, 224);
            for (int i = 0; i < input.length; i++) input[i] = luma(pixels[i]);
            try (OnnxTensor tensor =
                    OnnxTensor.createTensor(
                        env, FloatBuffer.wrap(input), new long[] {1, 1, 224, 224});
                OrtSession.Result res =
                    session.run(
                        Collections.singletonMap(
                            session.getInputNames().iterator().next(), tensor))) {
              FloatBuffer values = ((OnnxTensor) res.get(0)).getFloatBuffer();
              Bitmap scaled = Bitmap.createScaledBitmap(tile, 672, 672, true);
              scaled.getPixels(output, 0, 672, 0, 0, 672, 672);
              scaled.recycle();
              for (int i = 0; i < output.length; i++) {
                int c = output[i];
                float delta = (values.get() - luma(c)) * 255;
                output[i] =
                    Color.argb(
                        Color.alpha(c),
                        limit(Color.red(c) + delta),
                        limit(Color.green(c) + delta),
                        limit(Color.blue(c) + delta));
              }
              Bitmap enhanced = Bitmap.createBitmap(output, 672, 672, Bitmap.Config.ARGB_8888);
              canvas.drawBitmap(
                  enhanced,
                  new Rect(24, 24, 648, 648),
                  new Rect(x * 3, y * 3, x * 3 + 624, y * 3 + 624),
                  null);
              enhanced.recycle();
            }
          }
        return result;
      }
    }
  }

  static int limit(float n) {
    return Math.min(255, Math.max(0, Math.round(n)));
  }

  static float luma(int c) {
    return (.299f * Color.red(c) + .587f * Color.green(c) + .114f * Color.blue(c)) / 255;
  }
}
