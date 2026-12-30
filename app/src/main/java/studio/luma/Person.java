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

  public void close() {
    model.close();
  }
}
