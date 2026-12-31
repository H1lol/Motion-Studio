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
  scale / opacity keys. The layer record stores `kind = 1` and the cutout path
  in `layer_ui`, so save, open and undo keep it.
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
- App flow: Import a WAV in the Audio workspace (or from Home). Tap
  **Split Vocals + Music** on the audio layer card. The split writes
  `<name>_vocals.wav` and `<name>_instrumental.wav` next to the source and
  replaces the layer with the two stems. Audio layers store `kind = 2` and the
  source path in `layer_ui`.
- Limits: WAV input only today; other containers need a decode step first.
  This is DSP, not Demucs: centre-panned vocals separate well, mono or
  strongly reverberant mixes less well.

## Tests

`tools/ms_media_ai_test.cpp` (CTest name `ms_media_ai_test`):

- cutout of a synthetic picture: background corners go transparent, subject
  and an unconnected background-coloured square inside it stay opaque, PNG
  round trip keeps alpha;
- stem split of a synthetic stereo mix (centre tones + side-panned tones):
  vocals follow the centre source and reject the music, instrumental the
  other way round, stems sum back to the input; mono path stays finite and
  sums back; WAV round trip and the file wrapper write both stems.

## Not yet done

- No Android device run yet: the phone build and smoke test only run in CI.
- `ms::import_media()` is not called for these layers; the engine timeline
  stores them as blank text clips plus the `layer_ui` record.
- Rotation keys of image cutout layers are not drawn yet (X, Y, scale and
  opacity are).
