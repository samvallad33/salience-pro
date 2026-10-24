`source.svg` is independently authored private artwork made from a rounded rectangle,
two orbit outlines and two circles. No public icon, font, or contributor artwork was copied.
The pinned Tauri CLI 2.12.4 produces `icon.png`, `icon.icns`, and `icon.ico` from this source.
These replace the transport spike's 1×1 fixture pixel, which cannot form a Mac app icon.

Regenerate into a scratch folder with `tauri icon src-tauri/icons/source.svg --output <scratch>`,
then copy only the three desktop outputs. Mobile icons are not part of this application.
