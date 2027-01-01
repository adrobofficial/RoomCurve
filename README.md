# RoomCurve 5.1 — plug & play room correction for Windows

**RoomCurve corrects the sound of your 5.1 home cinema or surround system on the PC.**
Every program (browser, VLC, games, YouTube) plays into a virtual sound card. RoomCurve
measures the room with a microphone and a calibration file, builds the correction
automatically, and plays the corrected 5.1 sound on the real sound card connected to
your amplifier. **It works completely offline: the program never connects to the internet.**

> ⭐ **This is the main version of the project.** The whole interface was rebuilt from
> scratch for a **plug-and-play experience**: three pages (Setup → Measure → Correction),
> one measurement, one save. No manuals to study and no maze of options — install it,
> measure once, and listen.

> 🔗 **Original repository:** [github.com/orlandinialle12/RoomCurve](https://github.com/orlandinialle12/RoomCurve).
> This repository is an unofficial rebuild of the interface on top of that project. All
> credit for the original RoomCurve program, audio engine, measurement maths and manuals
> goes to its authors (see [Credits and licence](#credits-and-licence)).
>
> ⚠️ **Vibe coded — use at your own risk.** This project (the new interface, the build
> scripts and the changes in this repository) was written almost entirely by AI coding
> agents ("vibe coding") with light human direction. It comes with **no warranty at all**.
> **The author takes no responsibility** for any damage or loss caused by using it: broken
> hardware, damaged speakers or amplifiers, hearing damage, lost data or settings, or any
> other problem. Check the sound at low volume first and use it at your own risk.

![Setup page: sound cards, save/load settings, how it works](docs/uj/setup.png)

<p align="center">
  <img src="docs/uj/measure.png" width="49%" alt="Measure page: microphone, target curve, automatic levels, room plan with the listening layout and its seats, measurement button">
  <img src="docs/uj/correction.png" width="49%" alt="Correction page: Cinema and Music mode, volume, stereo-to-5.1 upmix">
</p>
<p align="center">
  <img src="docs/uj/correction-speaker.png" width="72%" alt="Per-speaker filters: level, delay, phase and editable filter type, frequency, gain and Q">
</p>
<p align="center"><sub>The new interface. Top: Setup. Middle: Measure (automatic levels, layout with its seats, measure at each seat) and Correction (mode, volume, Music stereo upmix). Bottom: per-speaker filters with editable filter type.</sub></p>

## What it does

- **Measures with a microphone** (e.g. UMIK-1) and its calibration file (.txt / .cal).
- **Automatic levels before measuring**: press *Set levels automatically*: RoomCurve
  plays a short sweep on each speaker, listens with the microphone and sets every
  speaker to the same level (about 10 seconds). The measurement then uses these
  levels, so every speaker is heard equally well.
- **One listening layout with its seats**: choose Chair, Armchair, Sofa, Desk, Bed or
  Standing. A sofa has 3 seats (left, centre, right), a bed 2 places (left, right);
  drag any seat in the room plan to move the whole layout. Measure at each seat you
  use: the correction is built from the average of all measured seats.
- **Target curve**: pick one of 6 ready curves (Cinema, Music, Extra bass, Warm,
  Bright, Flat). No manual curve editing needed.
- **Automatic correction**: level, delay and EQ for all 6 speakers, with an 80 Hz
  bass crossover. One measurement, one save.
- **Per-speaker correction page**: switch a speaker on/off, change level, delay and
  phase, and edit every filter — type (Peak, Low shelf, High shelf, High-pass,
  Low-pass, Notch), frequency, gain and Q.
- **Two listening modes**: *Cinema* (the correction as measured) and *Music*
  (+2 dB bass, +1.5 dB highs). In Music mode you can **upmix stereo to 5.1** — stereo
  music plays on all speakers, real 5.1 films stay 5.1.
- **Master volume** and mute, with the correction headroom included.
- **AC3 output** for optical / HDMI amplifiers that accept only compressed AC3.
- **Export and load settings**: one JSON file holds sound cards, microphone and
  calibration, curve, layout and seats, levels, measurements and filters — easy to move to another PC
  or a fresh installation.
- **Works offline**: all network access is blocked in the app (main process and page
  security policy). No updates, no telemetry, no accounts, no AI calls.
- **English interface**, clear neo-brutalist look.

## Install (Windows 10/11, 64-bit)

1. **Download the installer:**
   [RoomCurve-UJ-Windows.exe](https://github.com/adrobofficial/RoomCurve/releases/download/v3.26.0-uj/RoomCurve-UJ-Windows.exe)
   (preliminary build of the new interface; the file is updated automatically on every
   change to `main`, see [Releases](https://github.com/adrobofficial/RoomCurve/releases)).
   Windows may warn that the app is unsigned: *More info → Run anyway*.
2. **Install VB-CABLE** (free virtual cable): [vb-audio.com/Cable](https://vb-audio.com/Cable/).
   Restart the PC after installing it.
3. **Set Windows audio** (Win+R → `mmsys.cpl`): set **CABLE Input** to *5.1 Surround*,
   do the same for the real sound card, and make CABLE Input the default device.
4. Start **RoomCurve**, go through the three pages:
   - **01 Setup** — input: CABLE Input (virtual cable); output: the real sound card;
     optional AC3; press *Start audio*.
   - **02 Measure** — choose the microphone, load the calibration file, choose the
     target curve, press *Set levels automatically* (microphone at your seat), choose
     the layout and drag it to your seat, then *Start measurement here* for each seat
     you use (one run per seat, all 6 speakers, about 15 seconds).
   - **03 Correction** — fine-tune the speakers, choose Cinema or Music, set the
     volume, press *Save*.

## Requirements

- Windows 10 or 11, 64-bit PC
- A 5.1 (6-channel) sound card or HDMI output connected to your amplifier
- [VB-CABLE](https://vb-audio.com/Cable/) virtual sound card
- A USB measurement microphone (e.g. UMIK-1) with its calibration file for measuring

## How it is built

| Part | What it does |
|---|---|
| `main.js`, `preload.js` | Electron window, local files, starts the audio engine, blocks all network access |
| `app/index.html`, `app/uj.js`, `app/uj.css`, `app/uj-core.js` | The new three-page interface and its calculations |
| `app/dsp.js`, `app/calmath.js` | Filter, crossover, upmix and measurement mathematics (unchanged core modules) |
| `engine/*.cs` | Native Windows audio engine (C#): applies the correction in real time and sends AC3 when selected |

The audio never runs through JavaScript: the page only does the maths and the engine
plays the sound.

**Build from source:** double-click `CREA-INSTALLER.bat` (installs Node.js and the
.NET 8 SDK if missing; the installer lands in `installer\<version>`). The same build
runs on GitHub Actions (`.github/workflows/uj-windows.yml`) on every push to `main`
and uploads `RoomCurve-UJ-Windows.exe` to the Releases page.

## Credits and licence

Based on [RoomCurve](https://github.com/orlandinialle12/RoomCurve) by Alessandro
Orlandini, Mauro Ottonello, Stefano Barucchi and contributors. Free software under the
**GPL-3.0-or-later** licence — see `LICENSE.txt`. Third-party components are listed in
`THIRD-PARTY.txt`; VB-CABLE is a product of VB-Audio Software and is not included.

*Preliminary build of the new interface. The measurement and AC3 output still need
testing on real Windows systems with VB-CABLE and a 5.1 sound card.*
