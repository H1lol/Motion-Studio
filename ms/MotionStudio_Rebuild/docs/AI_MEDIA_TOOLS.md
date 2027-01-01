# Media tools: background removal and stem separation

Two media tools sit in the C++ engine and in the native phone UI. They follow
the ideas of `nadermx/backgroundremover` (cutout for stills) and
`paladini/voice-separator-demucs` / `anomalyco/bloodshot` (stems for audio),
without shipping a neural model.

## Background removal (cutout)

- Engine: `ms::remove_background()` in `native/cpp/media/bg_remove.cpp`
  (header `include/ms_bg_remove.hpp`). Image file I/O:
  `ms::load_image_file()` / `ms::save_png_file()` in `media/image_io.cpp`
  (stb_image / stb_image_write, public domain).
- How it works: the border of the picture is sampled into up to four
  background colour clusters. Pixels near one of those colours that connect to
  the border are removed (flood fill); matching pixels inside the subject stay
  opaque. A soft colour-distance ramp and a small alpha blur (feather) make the
  edge. Options: `tolerance`, `softness`, `feather`, `clusters`.
- App flow: Import a PNG / JPEG / BMP / TGA / WebP. The cutout is saved next to
  the source as `<name>_cutout.png` and arrives as an image layer on the
  timeline (top). Image layers draw over the viewer frame with their X / Y /
  scale / opacity / **rotation** keys. The layer record stores `kind = 1`, the
  cutout path and the crop values in `layer_ui`, so save, open and undo keep
  them.
- Cropping: select an image layer and open the inspector (Adjust). Under the
  five transform rows there are four crop sliders: Crop L, Crop T, Crop R,
  Crop B (0 .. 45 % inset of the source image). The viewer shows only the kept
  part, keeps its aspect, and rotation turns it about its centre. One side of
  an axis keeps 10 % of the picture minimum. `0..0.45` fractions live in
  `Layer::crop_l/t/r/b` (draw command uv rectangle in the software renderer).
- Limits: a colour/region matte, not a neural network. It works best on a
  subject against a fairly even background; a busy photo background needs a
  segmentation model behind the same call.

## Stem separation (vocals + instrumental)

- Engine: `ms::separate_stems()` and `ms::separate_voice_file()` in
  `native/cpp/media/voice_separator.cpp` (header
  `include/ms_voice_separator.hpp`). WAV read/write: RIFF PCM 8/16/24/32 and
  32-bit float, extensible format.
- How it works: STFT (Hann window, 2048 points, hop 512) with two classic
  cues. Stereo placement: a lead vocal is centred (L == R), music spreads to
  the sides, so the centre ratio per bin gates the vocal mask. Harmonic vs
  percussive: median filters across time and across frequency give a soft
  harmonic mask. Vocal mask = centre ratio x harmonic mask. The instrumental
  stem is `original - vocals`, so the stems always add back to the input.
  Mono clips use the harmonic mask alone.
- App flow: Import a WAV, MP3, M4A, AAC, FLAC or OGG in the Audio workspace
  (or from Home). Tap **Split Vocals + Music** on the audio layer card. The
  split writes `<name>_vocals.wav` and `<name>_instrumental.wav` next to the
  source and replaces the layer with the two stems. Audio layers store
  `kind = 2` and the source path in `layer_ui`.
- Input formats: WAV is read natively; MP3 / M4A / AAC / FLAC / OGG are decoded
  by the platform decoder (MediaCodec on Android, ffmpeg on the desktop)
  through `ms::decode_audio_file()`. The decoded length is capped at 300 s for
  the split and 600 s for beat detection.
- Limits: this is DSP, not Demucs: centre-panned vocals separate well, mono or
  strongly reverberant mixes less well.

## Beat markers (auto and manual)

- Engine: `ms::detect_beats()` and `ms::detect_beats_file()` in
  `native/cpp/media/beat_detect.cpp` (header `include/ms_beat.hpp`). The onset
  strength is the rise of the short-time energy envelope; autocorrelation finds
  the tempo (60 .. 200 BPM), a phase scan finds the first beat, and each beat
  snaps to a nearby onset peak. It reads the same formats as the stem split.
- Timeline: beat marks are accent ticks in the ruler. They are snap targets
  too, so a clip edge or the playhead clamps to a beat when Snap is on.
- **Auto**: select an audio layer and tap the `Auto` chip in the timeline
  header. It analyses the selected layer's file and replaces the beat list.
  The chip shows only when an audio layer is selected. The notice shows the
  beat count and the BPM.
- **Manual**: move the playhead and tap `+Beat` to add a beat there. Tap it
  again on the same frame to remove that beat. The chip is lit when a beat is
  on the playhead.
- Beat marks live in `ui_state.beats` in the `.msproj` file, so save, open and
  undo/redo keep them.

## Tests

`tools/ms_media_ai_test.cpp` (CTest name `ms_media_ai_test`):

- cutout of a synthetic picture: background corners go transparent, subject
  and an unconnected background-coloured square inside it stay opaque, PNG
  round trip keeps alpha;
- stem split of a synthetic stereo mix (centre tones + side-panned tones):
  vocals follow the centre source and reject the music, instrumental the
  other way round, stems sum back to the input; mono path stays finite and
  sums back; WAV round trip and the file wrapper write both stems;
- rotated and cropped image draws: a 90 degree turn puts the red end of a test
  strip on top, a 50 % centre crop shows green .. blue only;
- beat detection on a 120 BPM click track (tempo, count, landing on clicks),
  and silence gives no beats;
- FLAC, OGG, MP3 and M4A files made with ffmpeg decode, split into stems and
  (OGG) give beats; skipped when ffmpeg is not available.

## Beat pulse, Smooth easing and layer effects on cutouts

- **Pulse** (timeline header, next to the beat chips): shows when a layer is
  selected and at least one beat mark exists. One tap replaces the layer's
  Scale track with a pop on every beat inside the clip: 100 at the beat
  (Ease Out), 116 ten hundredths of a second later (Ease In), back to 100 after
  0.3 s. The notice says how many beats got a pop. Undo brings the old Scale
  track back.
- **Smooth easing** (graph editor, sixth interpolation chip): the engine's
  Ease In-Out curve (quadratic in, quadratic out). It saves and loads through
  the engine curve like the other modes.
- **Effect stack on cutout layers**: the viewer bakes the enabled effects of an
  image layer into a copy of its picture before drawing it. Glow, Blur,
  Bright / Contrast, Saturation, Hue Shift, Vignette, Film Grain and Pixelate
  now change a cutout on screen, in stack order. The copy is cached per source
  image and remade when an effect parameter changes.

## Starter templates (two more)

- **Beat Drop** (16:9, 6 s): a title that pops on a 120 BPM beat grid with
  Smooth slides, a beat bar, and beat marks already placed every 0.5 s. The
  Pulse chip and Snap to beats work as soon as it opens.
- **Neon Glow** (9:16, 8 s): a vertical card with a neon title and glow bar,
  built with the Smooth easing.
- Home shows six starter tiles (three rows, two columns).

## Video export (Export panel)

- Open the **Export** button in the editor top bar. The card shows MP4 / H.264,
  the frame size (document size, long side capped at 1920 px, even numbers),
  the frame rate, the duration and the audio track (AAC, number of audio
  layers; or "No audio layers").
- Tap **Export video**. The C++ shell renders every composition frame at full
  export size through the engine (`bridge_export_frame`: engine frame plus the
  cutout image layers with their crop, rotation and effects) and mixes the
  audio layers into 48 kHz stereo PCM (`bridge_export_audio`: gain, pan, fade
  in / out, mute and solo, plus the master gain). The Android side
  (`NativeUiExporter.kt`) turns each frame into NV12, encodes it with the
  device H.264 encoder (`MediaCodec`), encodes the audio with the device AAC
  encoder (128 kbps) and writes the MP4 with both tracks through `MediaMuxer`.
- While it runs the panel shows a progress bar, the frame count and the
  percent, plus a **Cancel export** button. Back also cancels. Edits and
  workspace switches are locked during the job; the preview scale is restored
  when it ends.
- The file is saved on the phone in the app's Movies folder:
  `Android/data/com.motionstudio.app/files/Movies/<Project>_<date>_<time>.mp4`
  (falls back to app storage `exports/`). The panel then shows the file name,
  size and full path.
- One job per tap; after a finished, failed or cancelled job the button reads
  **Export video** / **Export again**. The encoder thread is polled by the UI
  timer; progress and the result reach the panel through `shell_export_status`.
- Limits: the audio mix is straight from the layer fields (gain, pan, fade
  in / out, mute, solo, master gain); the per-layer three-band EQ is not
  applied to the export mix. If the phone has no usable AAC encoder the job
  still saves the video without an audio track. The encoder requires a device
  H.264 encoder; the pipe is checked by the native test and CI compile, not yet
  on a phone here.

## Not yet done

- No Android device run yet: the phone build and smoke test only run in CI.
  The Android decoder path for MP3 / M4A / AAC / FLAC / OGG goes through
  MediaCodec, which has not been run on a device here.
- `ms::import_media()` is not called for these layers; the engine timeline
  stores them as blank text clips plus the `layer_ui` record.
- Cutout rotation turns the image about its centre on screen; the engine
  text-clip timeline does not rotate these layers itself.
- Beat marking uses the selected audio layer; there is no beat grid per clip
  yet, and no tempo field for effects.
- The audio track in the exported MP4 (`NativeUiExporter.kt`: MediaCodec AAC
  encoder + MediaMuxer) has not been run on a device here. Only one encoder
  choice (H.264) and the fixed capped resolution are offered; no bitrate or
  fps picker in the panel yet.
