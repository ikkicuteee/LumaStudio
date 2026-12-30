# Luma Studio

[Download the Android APK (v0.6.0, debug build)](https://github.com/ikkicuteee/LumaStudio/releases/download/v0.6.0/LumaStudio-0.6-debug.apk) · [All releases](https://github.com/ikkicuteee/LumaStudio/releases)

A local Android editor for stills, collages and short videos. Open this folder in Android Studio with JDK 17 or 21, SDK 35 and an updated Android System WebView. The app requires Android 10 or newer. Internet access is needed for the first Gradle build. The installed app has no Internet permission.

## Build and run

Set ANDROID_HOME to your SDK and JAVA_HOME to a JDK. On Windows run:

```powershell
.\gradlew.bat assembleDebug
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

On macOS or Linux use `bash gradlew assembleDebug`. For the test suite use `gradlew -PphoneCheck connectedDebugAndroidTest` on a dedicated test device. The phoneCheck property isolates test data under studio.luma.check. Without it the task can uninstall your editor and its data. To include inpainting, put the optional model described below at tools/testModels/migan.tflite before building tests. The tests use synthetic media and an Android test fixture.

## Editing

- Choose Photo or Video, then Gallery or Files. Photo also offers Blank and Collage. Google Photos availability depends on the enabled provider and downloaded media. Keep original files available. Removing an original or revoking the grant can prevent reopening it.
- In a photo, drag to position the current layer and pinch to resize it. Select layers from Layers. Use Adjust for global adjustments and Advanced for RGB curve points, radial or linear gradients, color range and brush selection. Select Brush and draw over the area after setting an adjustment. Use Cutout to isolate a subject and choose a backdrop. PNG preserves transparency.
- In a collage, pick multiple images and change the spacing and corner radius in Canvas. Move, resize or rotate individual layers. Grid resets positions.
- On the video timeline select a clip, move the playhead, then Split or Trim. Clips on the main track play in order. Choose Effects on an incoming clip to set its transition. In Layers, add overlays, voice, text or audio at the playhead. Select an audio clip to read its waveform. For picture-in-picture sound, extract the audio to a separate track.
- The scrub view shows a frame approximation. For complex edits, Play builds a temporary low-resolution MP4 with the full filter graph. Keep the app open for rendering. Start with a short clip at 720p. Use hardware encoding only when the device supports the selected profile.
- Save stores project data in the app's SQLite database. Rename or delete via the project menu. The most recently open project is restored at launch. Export publishes to Pictures/Luma Studio or Movies/Luma Studio. Uninstalling deletes project data and voice recordings. Gallery exports are separate.

## Code

The Android activity and bridge live in app/src/main/java/studio/luma. Movie builds FFmpeg arguments, Person runs the bundled LiteRT model, studio.js manages project state and rendering, and pixels.js runs image adjustments in a worker. See ROADMAP.md for supported features, test coverage and remaining work.


## Version 0.2.0

- Select HD/HQ 1440p in the export dialog. A 16:9 project renders at 2560 × 1440. Portrait swaps the dimensions. The suggested bitrate is 24 Mbps at 24/30 fps or 40 Mbps at 60 fps. Check available storage first.
- Play follows the whole timeline. See version 0.5.0 below. For unavailable media, use Relink and choose a replacement of the same kind.
- Import SubRip (.srt) captions as editable timed titles, up to 100 cues per import. Review timings before export. These are burned into the picture. Save SRT exports imported cues with edited text and timing. If there are no imported cues it uses all text tracks.
- Object selection recognizes the 20 Pascal VOC categories. Refine edges manually. Restoration upscales luminance in tiles from a source reduced to at most 1024 pixels on its longest side. Keep the original for comparison.
- For optional painted object removal, review [MI-GAN terms](https://github.com/Picsart-AI-Research/MI-GAN#license), then download the [specific model](https://huggingface.co/litert-community/MI-GAN-512-Places2-LiteRT/resolve/main/migan_fp16.tflite) if permitted. Choose Load MI-GAN model in the image repair controls. The editor verifies the file and keeps a private copy. The APK and source archive omit these weights.





## Version 0.3.0

- Hold Compare to see the source of the first image layer. Release to return to your edit. Scroll the labeled photo toolbar sideways for additional tools. Tap the checkmark to close a panel. Changes apply live and Undo reverses them.
- In Cutout, choose Remove BG or Green screen. Start with a single image. Other layers remain visible. Transparent projects default to PNG.
- In video, tap a thumbnail to edit that clip. The highlight and clip label identify the selection. Drag the time ruler to scrub and release to select the clip under the playhead when editing the main track. Tap + at a boundary to insert before, between or after clips. Media on the wheel adds after the current clip. Layers and Audio use the playhead.
- Video Cutout renders a preview before confirming green screen creation. Review the mask, then export.
- The Android tests use 1-second synthetic 30 fps sources to probe 1440p and 2160p device H.264 and HEVC. These checks require supported hardware and can fail on other phones.



## Version 0.4.0

- Photo and Video open the import options. Projects contains saved edits, project management and Settings. Tap outside a dialog to dismiss it without applying form changes.
- Select a video clip and drag either peach handle on the time ruler inward to trim. Drag outward to reveal available source footage. Release to commit one undoable edit. The minimum source length is 80 ms. The originals remain unchanged.
- Drag between the handles on the ruler to move the playhead. Use Clips > Split to divide a clip at that position, or Trim / time for exact values. The plus controls below the ruler insert clips.

## Version 0.5.0

- Press Play to follow the timeline from the playhead. Tap a thumbnail to jump to a position. During playback or while paused, press Cut to split the main video at that time. Each side needs at least 80 ms of source footage. Undo reverses the cut. Use Layers and Split for a selected overlay.
- Simple cuts stream source clips directly. Edits with transitions, extra tracks or cutouts prepare a composite first. Replay uses that preview until the edit changes. Loading a new source may briefly interrupt playback.
- Move, pinch and draw with a live preview. The editor reuses processed layer pixels and recomputes full-resolution exports separately.
- Photo cutouts interpolate the subject mask using source luminance at edges. Video refines the 256 × 256 prediction on a 512 × 512 grid. Feather softens boundaries. Fine hair, motion and similar foreground and background colors can still produce artifacts.

## Version 0.6.0

- Projects has separate Photos and Videos tabs with counts. Photos includes collages.
- Choose resolution when exporting. Screen is selected every time, including when reopening an older project. It fits the project inside the display's physical pixel dimensions in the correct orientation. For example, 1260 × 2800 gives 2240 × 1260 for landscape 16:9. Video dimensions round to even pixels.
- Choose HD, Full HD, HD/HQ 1440p, 4K, or Custom to override Screen for one export. Check the pixel dimensions shown next to each option. Custom exposes editable width and height. These choices do not resize the project or original media.

## Publishing Android builds

The maintainer's Windows checkout uses a local post-commit hook. Commits on main automatically push to GitHub. For a new version, bump both versionName (X.Y.Z) and versionCode in app/build.gradle. The hook builds the pushed commit with the local Android debug key, checks its package, version and signing certificate, then attaches the APK to a public GitHub Release. After GitHub confirms the upload digest, the hook commits and pushes the new download link. Existing versions are never replaced.

The hook is local to the configured checkout. GitHub web edits and other clones do not run it. The scripts require Git Bash, GitHub CLI with repository write access, JDK 17 or 21, Android SDK 35, Build Tools 36.1.0, and the original signing key. Local Git settings luma.javaHome and luma.androidHome override JAVA_HOME and ANDROID_HOME. The hook source is scripts/post-commit.

Run the following in Git Bash on the publishing computer to verify a build without uploading it.

```bash
bash scripts/publish-apk.sh --check
```

If a push fails, resolve the Git error first. After main is synchronized, run `bash scripts/publish-apk.sh` to retry publishing or restore the download link. Check GitHub Releases for an unfinished draft if an upload was interrupted. See DEPENDENCIES.md for outstanding distribution review.
