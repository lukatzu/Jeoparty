# Jeoparty

> **[English](#english) · [Suomeksi](#suomeksi)**

---

<a id="english"></a>
## English

An interactive, TV game show-inspired music trivia game for your local network. Powered by a lightweight Python Flask server, it synchronizes game state in real time (`SSE` + `BroadcastChannel` + HTTP polling fallback) across three roles: the shared **TV Showcase**, the **Host Control Console**, and **Team Phone Buzzers**.

- **Live Bilingual UI (`FI | EN`):** Switch between Finnish and English on the fly from the Launcher (`/`) or Host Console (`/host`) — all connected TV, host, and player screens update instantly. You can also set the default startup language via `JEOPARTY_LANG=en` (or `fi`).

### Views & Routes

1. **Launcher (`/`)**
   - Brings all three role views together in one place with a live `FI | EN` language switcher.
   - Displays the local network join URL (`http://<LAN-IP>:5000/play`), a one-click copy button, and an offline **QR code**.

2. **TV Showcase (`/tv`)**
   - Open on a big screen, TV, or projector (press `F` to toggle fullscreen).
   - Displays the join URL & scannable **QR code** in the lobby, the game board, team scoreboard, Daily Double and buzz spotlights, a 60fps audio visualizer, and **plays all music and sound effects**.
   - **Important:** Click **"START BROADCAST & AUDIO"** on the TV screen so the browser unlocks Web Audio and media playback.

3. **Host Control Console (`/host`)**
   - Open on the host's own device (laptop, tablet, or phone).
   - **Board Mirror & Spoilers:** See every tile's artist, song title, release year, and hint in advance.
   - **Board & Track Editor (`Edit Board`):** Create and edit categories, point values, and Daily Double tiles directly in the browser, generate a board in one click (**Generate from music/**), save and switch between multiple named boards (**Saved Boards** → `data/boards/`), preview tracks locally on your own device, set `start_sec` from the preview position, and save changes live to `data/board.json`.
   - **TV Audio Remote, Timeline & Seeking:** Play/resume, pause, restart, stop, jump **`-10 s`**, **`+15 s (Chorus)`**, or **`+30 s`**, scrub the seek slider, and adjust volume remotely.
   - **Judging & Team Management:** Judge answers (`CORRECT`, `HALF`, `WRONG`), manage Daily Double wagers, assign board control, and adjust team scores or game rules live.

4. **Team Buzzer (`/play`)**
   - Open on each team's phone (mobile-optimized `100dvh` layout).
   - Teams pick a name and color and tap the tactile buzzer as soon as they recognize the track.
   - Shows live turn status, lockouts, countdown timer, and late reaction delta in milliseconds (`Too late +X ms`).

### Setup & Running

Requires **Python 3.10+**.

```bash
# 1. Clone the repository and enter the project folder
cd jeoparty

# 2. Install dependencies (Flask, yt-dlp, imageio-ffmpeg)
pip install -r requirements.txt

# 3. Start the server (optionally set JEOPARTY_LANG=en or PORT=5000)
python app.py
```

On first startup, the server **automatically creates** `music/`, `data/`, and an initial `data/board.json`:
- If `music/` already contains audio files, a board is generated from those tracks.
- If `music/` is empty, a ready-to-play 5×5 starter board using the built-in synth is generated so the game works immediately after cloning.

Connect the server machine, TV screen, host device, and player phones to the same Wi-Fi or mobile hotspot (allow **Private networks** if Windows Firewall prompts), then open `/tv`, `/host`, and `/play`.

### Adding Your Own Songs & Multiple Saved Boards

Place local audio files (`.wav`, `.mp3`, `.ogg`, `.m4a`, `.flac`, `.aac`, `.opus`, `.webm`) inside **`music/`** (for example `music/90s Hits/Artist - Song.mp3` or `music/Artist - Album/01 - Song.wav`).

> **Git note:** `.gitignore` excludes all runtime and local media files (`data/`, `music/`, `*.wav`, `*.mp3`, `.env`, etc.), keeping the repository clean source code.

1. Open `/host` → **Edit Board**.
2. **Search or download MP3s (`Search YouTube or paste link → MP3`):** Search by artist/song or paste a URL to convert directly to 192 kbps MP3 inside `music/<Category>/` (requires `yt-dlp` + `imageio-ffmpeg`, installed by `requirements.txt`; safety limits: 15 min/track, 25 tracks/batch).
3. **Import a playlist (`Import Playlist`):** Paste a YouTube playlist URL, select tracks (or click **Pick Random 5**), and import them as a board category.
4. **Multiple Saved Boards (`Saved Boards`):** Enter a name and click **Save As** to archive boards in `data/boards/`. Load any saved board back into the editor (**Edit**) or activate it immediately (**Activate**).
5. Click **Save Board** to write `data/board.json` and update all connected screens immediately.

### Game Flow

```text
[1. Lobby]         Open /tv and enable audio -> teams scan QR code or open /play
       │
       ▼
[2. Game Board]    Host clicks "START GAME" and opens the tile chosen by the team in control
       │
       ▼
[3. Clue]          Host plays track (or skips +15 s) -> fastest team buzzes -> audio pauses
       │
       ├──▶ CORRECT (+100%)   Full points awarded, team gains board control, answer revealed
       ├──▶ HALF (+50%)       Artist or title only -> other teams can buzz to steal remaining 50%
       └──▶ WRONG             Team locked out for this clue -> remaining teams can steal
```

### Project Structure & Testing

```text
jeoparty/
├── app.py               # Flask server, routes, SSE stream, and REST APIs
├── board_loader.py      # Board templates, starter generator, and schema validation
├── game_engine.py       # Thread-safe game engine, audio scanner, saved boards, state machine
├── media_downloader.py  # YouTube/web search, playlist inspector, and MP3 downloader
├── requirements.txt     # Python dependencies (Flask, yt-dlp, imageio-ffmpeg)
├── LICENSE              # MIT License
├── static/
│   ├── css/             # theme.css, tv.css, controls.css
│   └── js/              # i18n.js, audio.js, host.js, play.js, tv.js, realtime.js, qrcode.js, launcher.js
├── templates/           # index.html, tv.html, host.html, play.html
└── tests/
    └── test_game.py     # Self-contained unit, API, spoiler-leak, and security tests
```

Run the automated test suite from the project root:

```bash
python -m unittest discover -s tests -v
```

---

<a id="suomeksi"></a>
## Suomeksi

Interaktiivinen, TV-ohjelman henkeen viimeistelty musiikkitietovisa lähiverkkoon. Peli toimii kevyellä Python Flask -palvelimella ja synkronoi pelitilanteen reaaliaikaisesti (`SSE` + `BroadcastChannel` + HTTP-varayhteys) kolmen roolin välillä: yhteisen **TV-näytön**, **juontajan ohjauspaneelin** ja **pelaajien puhelinpainikkeiden** kesken.

- **Kaksikielinen käyttöliittymä (`FI | EN`):** Vaihda suomen ja englannin välillä lennossa aloitusnäkymästä (`/`) tai juontajan paneelista (`/host`) — kaikki yhdistetyt TV-, juontaja- ja pelaajaruudut päivittyvät heti. Oletuskielen voi asettaa myös ympäristömuuttujalla `JEOPARTY_LANG=fi` (tai `en`).

### Näkymät ja reitit

1. **Aloitusnäkymä (`/`)**
   - Kokoaa kaikki kolme roolinäkymää ja `FI | EN` -kielivalitsimen yhteen paikkaan.
   - Näyttää lähiverkon liittymisosoitteen (`http://<LAN-IP>:5000/play`), kopiointipainikkeen sekä verkkovapaan **QR-koodin**.

2. **TV-näyttö (`/tv`)**
   - Avataan isolle ruudulle, televisiolle tai videotykille (koko näytön tila näppäimellä `F`).
   - Näyttää aulassa liittymisosoitteen ja **QR-koodin**, pelilaudan, pistetilanteen, Tuplapotti- ja painallustehosteet, äänivisualisaattorin sekä **toistaa kaiken musiikin ja ääniefektit**.
   - **Tärkeää:** Klikkaa TV-ruudun aloituksessa **"KÄYNNISTÄ LÄHETYS & ÄÄNET"**, jotta selain sallii äänen toiston.

3. **Juontajan ohjauspaneeli (`/host`)**
   - Avataan juontajan omalle laitteelle (läppäri, tabletti tai puhelin).
   - **Pelilaudan peili & spoilerit:** Näet jokaisen laatan artistin, kappaleen, vuoden ja vihjeen etukäteen.
   - **Pelilaudan ja kappaleiden muokkain (`Muokkaa lautaa`):** Luo ja muokkaa kategorioita, pistetasoja ja Tuplapotti-laattoja selaimessa, luo lauta yhdellä klikkauksella (**Luo lauta musiikkikansiosta**), tallenna ja vaihda useita nimettyjä pelilautoja (**Tallennetut laudat** → `data/boards/`), esikuuntele kappale omalla laitteellasi ja tallenna muutokset heti tiedostoon `data/board.json`.
   - **TV-ääniohjaus, aikajana & pikakelaus:** Soita/jatka, tauota, aloita alusta, pysäytä, hyppää **`-10 s`**, **`+15 s (Kertosäe)`** tai **`+30 s`**, vedä aikajanaa ja säädä äänenvoimakkuutta etänä.
   - **Tuomarointi & tiimien hallinta:** Tuomitse vastaukset (`OIKEIN`, `PUOLIKAS`, `VÄÄRIN`), hallitse Tuplapotti-panoksia, vaihda pelivuoroa ja muokkaa pisteitä tai asetuksia lennossa.

4. **Tiimin painike (`/play`)**
   - Avataan jokaisen tiimin omalla puhelimella (mobiilioptimoitu `100dvh`-näkymä).
   - Tiimi valitsee nimen ja värin ja painaa nopeuspainikkeesta heti kappaleen tunnistaessaan.
   - Näyttää reaaliajassa vuorotilan, lukitukset, vastausajan sekä myöhästymisen millisekunteina (`Myöhästyit +X ms`).

### Asennus ja käynnistys

Vaatii **Python 3.10+**.

```bash
# 1. Siirry projektikansioon
cd jeoparty

# 2. Asenna riippuvuudet (Flask, yt-dlp, imageio-ffmpeg)
pip install -r requirements.txt

# 3. Käynnistä palvelin
python app.py
```

Ensimmäisellä käynnistyksellä palvelin **luo automaattisesti** kansiot `music/` ja `data/` sekä alustavan pelilaudan `data/board.json`:
- Jos `music/`-kansiossa on jo musiikkitiedostoja, lauta luodaan suoraan niiden pohjalta.
- Jos `music/` on tyhjä, luodaan valmis 5×5-aloituslauta sisäisellä syntetisaattorilla, jotta peli toimii heti kloonauksen jälkeen.

Yhdistä palvelinkone, TV-ruutu, juontajan laite ja pelaajien puhelimet samaan Wi-Fi-verkkoon tai hotspotiin (salli **Yksityiset verkot** Windowsin palomuurista), ja avaa `/tv`, `/host` sekä `/play`.

### Omien kappaleiden lisääminen & usean laudan tallennus

Sijoita paikalliset äänitiedostot (`.wav`, `.mp3`, `.ogg`, `.m4a`, `.flac`, `.aac`, `.opus`, `.webm`) **`music/`**-kansioon (esim. `music/2010 Pop/Artisti - Kappale.mp3` tai `music/Artisti - Albumi/01 - Kappale.wav`).

1. Avaa `/host` → **Muokkaa lautaa**.
2. **Hae YouTubesta tai liitä linkki → MP3:** Hae artistin ja kappaleen nimellä tai liitä suora linkki — kappale muunnetaan 192 kbps MP3:ksi kansioon `music/<Kategoria>/` (turvarajat: 15 min / kappale, 25 kappaletta erässä).
3. **Tuo soittolista:** Liitä YouTube-soittolistan osoite, valitse kappaleet (tai paina **Arvo 5**) ja tuo ne suoraan kategoriaksi.
4. **Tallennetut laudat:** Anna laudalle nimi ja paina **Tallenna nimellä** (`data/boards/`). Voit myöhemmin avata minkä tahansa tallennetun laudan muokkaukseen (**Muokkaa**) tai suoraan aktiiviseksi pelilaudaksi (**Ota käyttöön**).
5. Paina **Tallenna pelilauta**, niin muutokset tallentuvat tiedostoon `data/board.json` ja päivittyvät heti kaikille laitteille.

### Automaattitestit

```bash
python -m unittest discover -s tests -v
```

### Lisenssi / License

[MIT License](LICENSE)
