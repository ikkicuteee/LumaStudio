# Luma Studio

After verifying a Luma Studio update, commit the relevant project files to main. This checkout automatically pushes to the public repository ikkicuteee/LumaStudio. For new app versions, increment both versionCode and versionName in app/build.gradle before committing. The local hook builds the signed debug APK, publishes it to GitHub Releases, and commits the README download link. Don't manually advance the link.

Confirm the remote main commit, release asset, and README link match. Report failures. If necessary run bash scripts/publish-apk.sh from Git Bash after the source push. Never commit build outputs, optional MI-GAN weights, local settings, credentials, or keystores.
