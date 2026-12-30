# Build and asset provenance

- Android 10–16 target environment. Android Gradle Plugin 8.6.0, Gradle wrapper 8.10.2, Java 17 language level. Wrapper files came from the Gradle v8.10.2 source distribution (Apache 2.0).
- FFmpegKit Android fork `com.moizhassan.ffmpeg:ffmpeg-kit-16kb:6.1.1` and its transitive smart-exception dependency. [Published artifact](https://repo.maven.apache.org/maven2/com/moizhassan/ffmpeg/ffmpeg-kit-16kb/6.1.1/). Its POM names LGPL v3, but the packaged ARM64 libavcodec contains the configure flags `--enable-gpl`, `--enable-version3` and `--enable-libopenh264`. Resolve the actual combined distribution terms, corresponding source and notices before public distribution. OpenH264 and platform HEVC encoders also warrant codec licensing review.
- Google LiteRT 1.2.0 provides the on-device interpreter. The bundled [MediaPipe float16 selfie segmenter](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite) uses a 256 by 256 RGB input. Its SHA-256 is `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b`. Confirm redistribution rights and include the model's applicable terms before publishing.
- AndroidX test runner and JUnit extensions are test dependencies. [MediaPipe portrait](https://storage.googleapis.com/mediapipe-assets/portrait.jpg) is included only in instrumentation test assets. The app APK excludes this fixture.
- All user-selected fonts, photos and recordings stay on the device. Third-party document providers can fetch remote files according to their own settings.


## 0.2 additions

- [MediaPipe DeepLab v3](https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/latest/deeplab_v3.tflite), objects.tflite SHA-256 ff36e24d40547fe9e645e2f4e8745d1876d6e38b332d39a82f0bf0f5d1d561b3.
- Microsoft ONNX Runtime Android 1.20.0 and [ONNX model zoo super-resolution-10](https://media.githubusercontent.com/media/onnx/models/main/validated/vision/super_resolution/sub_pixel_cnn_2016/model/super-resolution-10.onnx), sr.onnx SHA-256 85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e.
- Optional [MI-GAN LiteRT conversion](https://huggingface.co/litert-community/MI-GAN-512-Places2-LiteRT), SHA-256 ef53f8dca69e5ce29629441128322c4d9a0a527b2a043703e0ab497f2463c25f. [Upstream terms](https://github.com/Picsart-AI-Research/MI-GAN#license) distinguish model weights from code. Keep test weights out of distribution packages. Review redistribution rights for all models before release.

