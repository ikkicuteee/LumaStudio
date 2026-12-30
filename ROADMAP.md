# Luma Studio for Android

Target Android 10+ (API 29), compile/target 35. New standalone project. A Java activity owns Android media access, storage, recording, codecs and local inference. A bundled WebView UI uses Canvas for compositing and touch gestures. Only trusted packaged assets can call the bridge. Media stays on the device. No web server or account is required.

## Implementation order

1. Dashboard and themes, document grants and local editable project snapshots.
2. Shared photo/collage layer model, preview, adjustment renderer, history and still export.
3. Time based clip and audio model, proxy rendering, MP4 output and recovery.
4. Pixel masks using the bundled MediaPipe selfie segmenter with LiteRT. Refine and apply to stills and moving footage.
5. Validate builds, synthetic media and device behavior. Track gaps here.

Android's document picker can show Google Photos when the provider is enabled. Originals remain provider references. Size-limited previews and temporary render files reduce memory use. Canvas compositing can use WebView hardware acceleration. Pixel math, FFmpeg filters and LiteRT CPU inference are expensive. Hardware encoders and display orientation behavior vary by device.

Dependencies include Android SDK, Gradle, FFmpegKit 16 KB fork, Google LiteRT and the MediaPipe selfie segmentation model. Review the exact FFmpeg build flags, third-party notices, source distribution obligations and model license before release.


## Build 0.2.0 checklist

- [x] Local dashboard, three themes, settings, project filters, thumbnails, rename/delete and reopen.
- [x] Android 13+ Photo Picker and Android 10+ document picker, persisted read grants and local SQLite snapshots. Autosave can be disabled.
- [x] Canvas, ratio presets, fit/fill, numeric crop, transforms, presets, auto brightness, text, drawing, frames, undo/redo, JPEG and PNG.
- [x] RGB point curves, color, detail, grain, distortion and perspective adjustments. Selective brush, color, luminance and gradient controls. Clone stamp and person masks.
- [x] Multi-image grid and freeform arrangements with layer ordering, opacity, blend modes, corners and spacing.
- [x] Landscape video timeline with split, trim, duplicate, reorder, join, overlay tracks, audio mixing, voice recording, peak display, zoom and scrubbing.
- [x] Clip speed, continuous video speed ramps with stepped audio tempo updates, reverse, fades, image watermarks, timed text, transitions, color and audio effects. MP4 export with adjustable dimensions, bitrate and frame rate.
- [x] Offline pixel-level human segmentation, green/image/video replacement, temporal blending and edge controls. Photo transparency uses PNG.
- [x] MediaStore publishing with collision suffixes and pending-file cleanup.
- [ ] Extend automated and manual testing to more Android versions, low memory devices and providers.
- [x] DeepLab object classes, optional MI-GAN object removal, tiled neural restoration and per-hue controls.
- [x] Drag crop, painted layer masks, sticker and shape library, type styling.
- [x] Speed ramps, spin transition, timed title and SRT editing, position keyframes.
- [x] Single-clip streaming with optional WebGL 2 grading, encoder selection, relinking and shared asset cleanup.
- [x] HD/HQ 1440p short-edge preset.
- [ ] Complete licensing and distribution review. See DEPENDENCIES.md.

## Operational limits

The foreground activity owns the encoder. Background termination can interrupt a render. A saved project can be reopened and rendered again. In-progress exports do not resume. During a long export keep the app open. Some edit operations still allocate full canvas buffers. Still output has a 16 megapixel guard, and devices can run out of memory below that limit. JPEG quality is configurable. PNG compression is lossless. Color management, EXIF preservation and RAW workflows are outside this build.

The timeline is optimized for short edits. Long reverse operations can consume substantial memory. The playhead steps at the chosen project frame rate. The scrub image approximates the composition and Preview renders the actual effects. Video masks are sampled and blended on CPU. Hair detail, fast motion, occlusions and multiple people can produce artifacts. MP4 has an opaque background. The H.265 option needs a platform encoder. The software H.264 library and device encoders can reject high frame rates, dimensions or combinations. 4K performance is unverified.

## 0.3.0 device coverage

On TECNO CM8, Android 16, 13 instrumentation tests passed. The editor checks cover the collapsed photo toolbar and opening Crop, creating a portrait mask, both photo confirmation messages, generating a green-screen movie preview, timeline thumbnails, and choosing the middle insert action with a simulated picker response.

MediaCodec used the MediaTek AVC and HEVC encoders for 2560 × 1440 (24 Mbps target) and 3840 × 2160 (48 Mbps target). Each probe encoded one second of synthetic video at 30 fps, checked the reported dimensions and duration and decoded a frame. These are encoder checks, not long-form timeline benchmarks. Sustained operation, thermal behavior and 4K60 remain unverified.

## 0.2.0 device coverage

TECNO CM8 on Android 16. The media test exercises live WebGL, a rendered preview, and a software H.264 export with speed ramp, spin and moving text. It checks a decoded 2560 × 1440 frame and presence of audio. Hardware AVC and HEVC are separate short synthetic 720p tests. The 60 fps preset bitrate is checked separately from encoding. Other cases include shared-file cleanup, color adjustment, segmentation, restoration and optional inpainting. These checks do not establish visual quality, real-time performance or support across all resolutions. See the device XML for individual outcomes.

## 0.1.0 verification record

A connected Android 16 TECNO CM8 ran the three instrumentation cases in RenderTest. The final run recorded 3 passed, 0 failures, 0 skipped. One earlier palette assertion compared scroll width directly to the browser viewport. The final check requires the main element's content to fit its own client width and allows a single CSS pixel for viewport rounding.

- Photo case used an app-generated red bitmap, checked adjusted pixels and undo/redo, reopened the saved edit, decoded JPEG and PNG at 600 by 400, checked a duplicate filename suffix, created a two-item collage and checked the dashboard width with each palette.
- Movie case generated a short source with test audio, split and restored clips through the landscape UI, reopened the project and read audio peaks. It decoded an MP4 preview with segmentation, crossfade and a second audio track, checked approximate duration and player readiness, and decoded a published 1280 by 720 MP4 with an audio track and a timed text layer.
- Portrait case checked foreground and background confidence on one MediaPipe photo and repeated inference on an identical frame. The video fixture has no human. This does not measure moving-subject quality, hair preservation or lip sync.

## Remaining acceptance checks

1. Open a gallery image and cloud-provider image, then restart offline. Verify access, orientation, custom font loading, mask alignment after transforms and recovery after a process kill.
2. Check a portrait and landscape project on a small phone and tablet. Exercise all three themes with large fonts and accessibility services.
3. Record voice-over with approval and denial, mix it with a sustained video, and compare audio sync against visible claps, including cuts and transitions.
4. Test an actual moving person, a still backdrop and looping video backdrop. Inspect edge motion in exported frames.
5. Test cancellation, low storage, reboot and cache clearing. Exercise device H.264 and HEVC separately at 720p through 4K at 24, 30 and 60 fps where supported.

## 0.5.0 device coverage

On Android 16 (TECNO CM8), all 14 tests passed. The photo test checks actual canvas pixels during a held drag and brush stroke. The cutout checks include partial alpha coverage on a portrait and a 512-square video mask. The media test streams across a clip boundary, pauses, then cuts a playing composite preview without scrubbing. Existing export and codec checks are included. These checks do not measure sustained frame rate or mask quality across arbitrary scenes.
