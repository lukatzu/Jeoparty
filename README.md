# Biisi-Jeopardy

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
   - **Pelilaudan ja kappaleiden muokkain (`Muokkaa lautaa`):** Luo ja muokkaa kategorioita, pistetasoja ja Tuplapotti-laattoja suoraan selaimessa, valitse äänitiedosto automaattisesti skannatusta `music/`-kansiosta, esikuuntele kappale omalla laitteellasi, aseta alkuhetki (`start_sec`) esikuuntelukohdasta ja tallenna muutokset suoraan tiedostoon `data/board.json`.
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
cd biisi-jeopardy

# 2. Asenna tarvittavat riippuvuudet (Flask)
pip install -r requirements.txt

# 3. Käynnistä palvelin
python app.py
```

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

## Omien kappaleiden lisääminen (`music/` & `data/board.json`)

Kaikki musiikkitiedostot (`.wav`, `.mp3`, `.ogg`, `.m4a`, `.flac`, `.aac`, `.opus`, `.webm`) kuuluvat **`music/`**-kansioon (esimerkiksi albumeittain järjestettynä `music/Artisti - Albumi/01 - Kappale.wav` tai suoraan `music/Artisti - Kappale.mp3`).

> **Huomio Git-käytöstä:** Projektin `.gitignore` sulkee automaattisesti pois kaikki `music/*`-tiedostot, äänipäätteet (`*.wav`, `*.mp3` jne.) sekä pelin ajonaikaisen tilatiedoston `data/state.json`. Vain koodi, pelilautamallit ja tyhjä `music/.gitkeep` tallentuvat Gitiin. Jos kloonaat projektin ilman paikallisia äänitiedostoja, voit pelata myös mukana tulevalla `data/board.demo.json`-syntetisaattorilaudalla (kopioi se tiedostoksi `data/board.json`) tai liittää omat biisisi `music/`-kansioon ja valita ne muokkaimessa.

### Tapa A: Muokkaa pelilautaa suoraan selaimessa (suositeltu)

1. Kopioi omat äänikansiot tai kappaleet kansioon `music/`.
2. Avaa juontajan paneeli `/host` ja paina yläpalkista **Muokkaa lautaa**.
3. Valitse haluamasi ruutu, valitse kappale **Äänitiedosto / lähde** -alasvetovalikosta (juontaja voi esikuunnella biisin ja poimia alkuhetken yhdellä napilla) ja paina **Tallenna pelilauta**. Muutokset tallentuvat tiedostoon `data/board.json` ja päivittyvät heti kaikille ruuduille.

### Tapa B: Muokkaa tiedostoa `data/board.json` käsin

```json
"audio": {
  "type": "file",
  "src": "music/Arctic Monkeys - AM/01 - Do I Wanna Know_.wav",
  "start_sec": 0,
  "end_sec": null
}
```

- `type`: `"file"`, kun `src` osoittaa paikalliseen äänitiedostoon, tai `"demo"` sisäiselle Web Audio -syntetisaattorille.
- `start_sec`: aloituskohta sekunteina (oletus `0`).
- `end_sec`: lopetuskohta sekunteina tai `null`, jolloin koko kappale soi loppuun asti ilman 30 sekunnin katkaisua.
- Julkinen näkymä (`/tv` ja `/play`) vastaanottaa suojatun reitin `/api/audio/<clue_id>`, joka suoratoistaa äänen HTTP `Range`-pyynnöillä vasta laatan ollessa aktiivinen tai paljastettu – tiedostonimet eivät vuoda pelaajille etukäteen.
- Käsin tehdyt muutokset saa käyttöön painamalla `/host`-yläpalkista **Lataa lauta**.

---

## Pelin kulku ja pikakertaus juontajalle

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
biisi-jeopardy/
├── app.py               # Flask-palvelin, reitit, SSE-stream ja REST-rajapinnat
├── board_loader.py      # board.json-lataus, skeemavalidointi ja normalisointi
├── game_engine.py       # Säieturvallinen pelimoottori, kappaleskanneri ja tilakone
├── requirements.txt     # Python-riippuvuudet (Flask==3.1.2)
├── music/               # Paikalliset äänitiedostot ja albumikansiot (ei Gitissä)
│   └── .gitkeep
├── data/
│   ├── board.json       # Aktiivinen pelilauta
│   └── board.demo.json  # Varmuuskopio sisäänrakennetusta demo-syntetisaattorilaudasta
├── static/
│   ├── css/             # theme.css, tv.css, controls.css
│   └── js/              # audio.js, host.js, play.js, tv.js, realtime.js, qrcode.js, launcher.js
├── templates/           # index.html, tv.html, host.html, play.html
└── tests/
    └── test_game.py     # Yksikkö-, API-, spoilerisuoja-, äänentoisto- ja tietoturvatestit
```

Aja automaattitestit juurikansiosta komennolla:

```bash
python -m unittest discover -s tests -v
```
