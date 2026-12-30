package studio.luma;

import android.content.Context;
import android.graphics.Bitmap;
import java.io.*;
import java.nio.*;
import org.tensorflow.lite.Interpreter;

final class Person implements AutoCloseable {
  final Interpreter model;
  final int[] pixels = new int[256 * 256];
  final ByteBuffer input = buffer(pixels.length * 12), output = buffer(pixels.length * 4);
  final byte[] previous = new byte[pixels.length];
  boolean hasPrevious;

  static ByteBuffer buffer(int n) {
    return ByteBuffer.allocateDirect(n).order(ByteOrder.nativeOrder());
  }

  Person(Context ctx) throws IOException {
    try (InputStream in = ctx.getAssets().open("person.tflite")) {
      ByteBuffer modelBytes = buffer(in.available());
      byte[] chunk = new byte[8192];
      int n;
      while ((n = in.read(chunk)) > 0) modelBytes.put(chunk, 0, n);
      modelBytes.rewind();
      model = new Interpreter(modelBytes, new Interpreter.Options().setNumThreads(3));
    }
  }

  byte[] mask(Bitmap frame, double history) {
    Bitmap b = Bitmap.createScaledBitmap(frame, 256, 256, true);
    b.getPixels(pixels, 0, 256, 0, 0, 256, 256);
    if (b != frame) b.recycle();
    input.rewind();
    output.rewind();
    for (int c : pixels) {
      input.putFloat((c >> 16 & 255) / 255f);
      input.putFloat((c >> 8 & 255) / 255f);
      input.putFloat((c & 255) / 255f);
    }
    input.rewind();
    model.run(input, output);
    output.rewind();
    for (int i = 0; i < previous.length; i++) {
      float a = Math.max(0, Math.min(1, output.getFloat())) * 255;
      if (hasPrevious) a += history * ((previous[i] & 255) - a);
      previous[i] = (byte) Math.round(a);
    }
    hasPrevious = true;
    return previous;
  }

  // The 256-square prediction is a confidence field, not a hard stencil.
  // Weight its four nearest samples by their similarity to the decoded frame.
  private final int[] detail = new int[512 * 512];
  private final byte[] refined = new byte[512 * 512];

  private static int luminance(int rgb) {
    return ((rgb >> 16 & 255) + 2 * (rgb >> 8 & 255) + (rgb & 255)) / 4;
  }

  byte[] videoMask(Bitmap frame, double history) {
    byte[] coarse = mask(frame, history);
    Bitmap large = Bitmap.createScaledBitmap(frame, 512, 512, true);
    large.getPixels(detail, 0, 512, 0, 0, 512, 512);
    if (large != frame) large.recycle();
    for (int y = 0; y < 512; y++)
      for (int x = 0; x < 512; x++) {
        int left = (x - 1) >> 1, top = (y - 1) >> 1;
        int i = y * 512 + x;
        int guide = luminance(detail[i]);
        float sum = 0, weight = 0;
        for (int dy = 0; dy <= 1; dy++)
          for (int dx = 0; dx <= 1; dx++) {
            int u = Math.min(255, Math.max(0, left + dx)), v = Math.min(255, Math.max(0, top + dy));
            int k = v * 256 + u;
            int diff = guide - luminance(pixels[k]);
            int spatial = (dx == (x & 1) ? 1 : 3) * (dy == (y & 1) ? 1 : 3);
            float w = spatial / (900f + diff * diff);
            sum += w * (coarse[k] & 255);
            weight += w;
          }
        refined[i] = (byte) Math.round(sum / weight);
      }
    return refined;
  }

  public void close() {
    model.close();
  }
}
