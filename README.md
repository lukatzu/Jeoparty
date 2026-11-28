# Jeoparty

Interaktiivinen, TV-ohjelman henkeen viimeistelty musiikkitietovisa lähiverkkoon. Peli toimii kevyellä Python Flask -palvelimella ja synkronoi pelitilanteen reaaliaikaisesti (`SSE` + `BroadcastChannel` + HTTP-varayhteys) kolmen roolin välillä: yhteisen **TV-näytön**, **juontajan ohjauspaneelin** ja **pelaajien puhelinpainikkeiden** kesken.

---

## Näkymät ja reitit

1. **Aloitusnäkymä (`/`)**
   - Kokoaa kaikki kolme roolinäkymää yhteen paikkaan.
   - Näyttää lähiverkon liittymisosoitteen (`http://<LAN-IP>:5000/play`), yhden klikkauksen kopiointipainikkeen sekä verkkovapaan **QR-koodin**.

2. **TV-näyttö (`/tv`)**
   - Avataan isolle ruudulle, televisiolle tai videotykille (koko näytön tila näppäimellä `F`).
   - Aulanäkymässä näkyy suoraan liittymisosoite ja skannattava **QR-koodi**, jolla pelaajat pääsevät nopeasti peliin puhelimen kameralla.
   - Näyttää pelilaudan, tiimien pistetilanteen, Tuplapotti- ja painallustehosteet, äänivisualisaattorin sekä **toistaa kaiken musiikin ja ääniefektit**.
   - **Tärkeää:** Klikkaa TV-ruudun aloituksessa **"KÄYNNISTÄ LÄHETYS & ÄÄNET"**, jotta selain sallii Web Audio- ja mediatiedostojen toiston.

3. **Juontajan ohjauspaneeli (`/host`)**
   - Avataan juontajan omalle laitteelle (läppäri, tabletti tai puhelin).
   - **Pelilaudan peili & spoilerit:** Näet jokaisen laatan artistin, kappaleen, vuoden ja vihjeen etukäteen.
   - **Pelilaudan ja kappaleiden muokkain (`Muokkaa lautaa`):** Luo ja muokkaa kategorioita, pistetasoja ja Tuplapotti-laattoja suoraan selaimessa, luo uusi lauta yhdellä klikkauksella (**Luo lauta musiikkikansiosta**), tallenna ja vaihda useita nimettyjä pelilautoja (**Tallennetut laudat** → `data/boards/`), esikuuntele kappale omalla laitteellasi, aseta alkuhetki (`start_sec`) esikuuntelukohdasta ja tallenna muutokset suoraan tiedostoon `data/board.json`.
   - **TV-ääniohjaus, aikajana & pikakelaus:** Käynnistä (`Soita / Jatka`), tauota (`Tauko`), aloita alusta (`Alusta`), pysäytä (`Seis`), hyppää **`-10 s`**, **`+15 s (Kertosäe)`** tai **`+30 s`**, vedä toistokohdan liukusäädintä ja säädä äänenvoimakkuutta etänä.
   - **Tuomarointi & tiimien hallinta:** Tuomitse vastaukset (`OIKEIN`, `PUOLIKAS`, `VÄÄRIN`), hallitse Tuplapotti-panoksia, vaihda pelivuoroa (`Vuoro`) ja muokkaa pisteitä tai asetuksia lennossa.

4. **Tiimin painike (`/play`)**
   - Avataan jokaisen tiimin omalla puhelimella (mobiilioptimoitu `100dvh`-näkymä).
   - Tiimi valitsee nimen ja tunnusvärin ja painaa jätti-isosta nopeuspainikkeesta heti kappaleen tunnistaessaan.
   - Näyttää reaaliajassa vuorotilan, lukitukset, jäljellä olevan vastausajan sekä myöhästymisen millisekunteina (`Myöhästyit +X ms`).

---

## Asennus ja käynnistys

### 1. Vaatimukset ja asennus

Varmista, että koneella on asennettuna **Python 3.10+**.

```bash
# 1. Kloonaa projekti tai siirry projektikansioon
cd jeoparty

# 2. Asenna riippuvuudet (Flask)
pip install -r requirements.txt

# 3. Käynnistä palvelin
python app.py
```

Ensimmäisellä käynnistyksellä palvelin **luo automaattisesti** kansiot `music/` ja `data/` sekä alustavan pelilaudan `data/board.json`:
- Jos `music/`-kansiossa on jo musiikkitiedostoja, lauta luodaan suoraan niiden pohjalta.
- Jos `music/` on tyhjä, luodaan valmis 5×5-aloituslauta sisäisellä syntetisaattorilla, jotta peli toimii heti kloonauksen jälkeen.

Palvelin käynnistyy oletuksena porttiin `5000` (`PORT`-ympäristömuuttujalla vaihdettavissa) ja tulostaa konsoliin lähiverkon osoitteet (`/`, `/tv`, `/host`, `/play`).

### 2. Käyttö samassa lähiverkossa (Wi-Fi tai hotspot)

1. Yhdistä palvelinkone, TV-ruudun kone (jos eri laite), juontajan laite ja pelaajien puhelimet samaan Wi-Fi-verkkoon tai puhelimen mobiilitukiasemaan (hotspot).
2. Selvitä palvelinkoneen IP-osoite tarvittaessa Windowsissa komennolla `ipconfig` *(tai lue suoraan `/` ja `/tv`-näkymistä)*.
3. Jos Windowsin palomuuri kysyy verkko-oikeuksia Pythonille, salli **Yksityiset verkot** (Private networks).
4. Skannaa pelaajien puhelimilla QR-koodi TV-ruudulta tai avaa:
   - **TV / Videotykki:** `http://<TIETOKONEEN-IP>:5000/tv`
   - **Juontaja:** `http://<TIETOKONEEN-IP>:5000/host`
   - **Pelaajien puhelimet:** `http://<TIETOKONEEN-IP>:5000/play`

---

## Omien kappaleiden lisääminen (`music/` & pelilaudan muokkain)

Kaikki paikalliset äänitiedostot (`.wav`, `.mp3`, `.ogg`, `.m4a`, `.flac`, `.aac`, `.opus`, `.webm`) sijoitetaan **`music/`**-kansioon (esimerkiksi albumeittain `music/Artisti - Albumi/01 - Kappale.wav` tai suoraan `music/Artisti - Kappale.mp3`).

> **Huomio Git-käytöstä:** Projektin `.gitignore` sulkee pois kaikki generoituvat ja paikalliset tiedostot (`data/` eli `data/board.json` ja `data/state.json`, `music/` sekä äänitiedostot `*.wav`, `*.mp3` jne.). Näin Git-varasto sisältää pelkästään sovelluksen lähdekoodin ja tarvittavat kansiot luodaan automaattisesti käynnistyksessä.

### Tapa A: Hae suoraan YouTubesta tai muokkaa selaimessa (suositeltu)

1. Avaa juontajan paneeli `/host` ja paina yläpalkista **Muokkaa lautaa**.
2. **Yksittäinen kappale netistä (`Hae YouTubesta tai liitä linkki → MP3`):** Kirjoita artistin ja kappaleen nimi (esim. `Arctic Monkeys Do I Wanna Know`) ja paina **Hae**, tai liitä suora YouTube/SoundCloud-linkki ja paina **Lataa MP3**. Kappale muunnetaan automaattisesti 192 kbps MP3-tiedostoksi kansioon `music/<Kategoria>/` ja sen artisti, nimi sekä vuosi esitäytetään ruutuun.
3. **Koko kategoria soittolistasta (`Tuo soittolista`):** Liitä YouTube-soittolistan osoite, valitse kappaleet (tai paina **Arvo 5**) ja tuo niistä suoraan uusi pelikategoria.
4. Voit myös kopioida omat `.wav`/`.mp3`-kansiosi `music/`-hakemistoon ja luoda 5×5-laudan yhdellä painalluksella (**Luo lauta musiikkikansiosta**).
5. **Useamman laudan tallennus (`Tallennetut laudat`):** Anna laudalle nimi ja paina **Tallenna nimellä**, jolloin se arkistoituu kansioon `data/boards/`. Voit myöhemmin ladata minkä tahansa tallennetun laudan muokkaukseen (**Muokkaa**) tai suoraan aktiiviseksi pelilaudaksi (**Ota käyttöön**).
6. Paina **Tallenna pelilauta** — muutokset kirjoitetaan tiedostoon `data/board.json` ja päivittyvät heti kaikille laitteille.

> **Latausriippuvuudet:** `pip install -r requirements.txt` asentaa `Flask`:n lisäksi paketit `yt-dlp` ja `imageio-ffmpeg`, jolloin erillistä `ffmpeg`-asennusta ei tarvita. Latauksissa on turvarajana enintään 15 min / kappale ja 25 kappaletta erässä.

### Tapa B: Muokkaa tiedostoa `data/board.json` käsin

```json
"audio": {
  "type": "file",
  "src": "music/Artisti - Albumi/01 - Kappale.wav",
  "start_sec": 0,
  "end_sec": null
}
```

- `type`: `"file"`, kun `src` osoittaa paikalliseen äänitiedostoon, tai `"demo"` sisäiselle Web Audio -syntetisaattorille.
- `start_sec`: aloituskohta sekunteina (oletus `0`).
- `end_sec`: lopetuskohta sekunteina tai `null`, jolloin koko kappale soi loppuun asti ilman aikakatkaisua.
- Julkinen näkymä (`/tv` ja `/play`) saa käyttöönsä vain suojatun reitin `/api/audio/<clue_id>`, joka suoratoistaa äänen HTTP `Range`-pyynnöillä vasta laatan ollessa aktiivinen tai paljastettu.

---

## Pelin kulku

```text
[1. Aula]          Avaa /tv ja aktivoi äänet -> tiimit skannaavat QR-koodin tai avaavat /play
       │
       ▼
[2. Pelilauta]     Juontaja painaa "ALOITA PELI" ja avaa vuorossa olevan tiimin valitseman laatan
       │
       ▼
[3. Kappale]       Juontaja soittaa näytettä (tai kelaa +15 s) -> nopein tiimi painaa -> ääni taukoaa
       │
       ├──▶ OIKEIN (+100 %)   Täydet pisteet, pelivuoro siirtyy tiimille, vastaus paljastetaan
       ├──▶ PUOLIKAS (+50 %)  Vain artisti tai kappale oikein -> muut voivat ryöstää loput 50 %
       └──▶ VÄÄRIN            Tiimi lukitaan tältä laatalta -> muut voivat jatkaa ryöstöön
```

---

## Projektin rakenne ja testaus

```text
jeoparty/
├── app.py               # Flask-palvelin, reitit, SSE-stream ja REST-rajapinnat
├── board_loader.py      # Lautamallit, musiikkigeneraattori ja skeemavalidointi
├── game_engine.py       # Säieturvallinen pelimoottori, kappaleskanneri ja tilakone
├── media_downloader.py  # YouTube/web-haku, soittolistaluku ja MP3-lataaja
├── requirements.txt     # Python-riippuvuudet (Flask, yt-dlp, imageio-ffmpeg)
├── static/
│   ├── css/             # theme.css, tv.css, controls.css
│   └── js/              # audio.js, host.js, play.js, tv.js, realtime.js, qrcode.js, launcher.js
├── templates/           # index.html, tv.html, host.html, play.html
└── tests/
    └── test_game.py     # Yksikkö-, API-, käynnistys-, spoilerisuoja- ja tietoturvatestit
```

Aja automaattitestit juurikansiosta komennolla:

```bash
python -m unittest discover -s tests -v
```
