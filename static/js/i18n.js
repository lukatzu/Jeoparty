/**
 * Jeoparty — Bilingual i18n module (Finnish & English)
 * Synchronizes language across Launcher (/), TV (/tv), Host (/host), and Player (/play).
 */
(function (global) {
    'use strict';

    var STORAGE_KEY = 'jeoparty_lang';
    var VALID_LANGS = ['fi', 'en'];

    var DICTS = {
        fi: {
            // Common
            'common.points_short': '{n} p',
            'common.year_label': 'Vuosi: {year}',
            'common.hint_label': 'Vihje: {hint}',
            'common.category_fallback': 'Kategoria',
            'common.unknown_song': 'Tuntematon kappale',
            'common.team_fallback': 'Tiimi',
            'common.cancel': 'Peruuta',
            'common.close': 'Sulje',
            'common.save': 'Tallenna',
            'common.delete': 'Poista',
            'common.confirm': 'Vahvista',

            // Launcher (/)
            'launcher.page_title': 'Jeoparty — Aloitusnäkymä',
            'launcher.eyebrow': 'Musiikkitietovisa lähiverkossa',
            'launcher.subtitle': 'Valitse laitteen rooli. TV-ruutu näyttää pelilaudan ja soittaa kappaleet, juontaja ohjaa peliä ja tiimit kilpailevat omilla puhelimillaan.',
            'launcher.tv_badge': 'Yhteinen ruutu',
            'launcher.tv_title': 'TV-näyttö',
            'launcher.tv_desc': 'Pelilauta, tiimien pistetilanne, Tuplapotti-efektit ja kappaleiden äänentoisto videotykille tai televisiolle.',
            'launcher.tv_cta': 'Avaa /tv',
            'launcher.host_badge': 'Juontaja',
            'launcher.host_title': 'Juontajan ohjauspaneeli',
            'launcher.host_desc': 'Näe oikeat vastaukset etukäteen, ohjaa äänentoistoa, tuomitse vastaukset ja hallitse tiimejä reaaliajassa.',
            'launcher.host_cta': 'Avaa /host',
            'launcher.play_badge': 'Pelaajat',
            'launcher.play_title': 'Tiimin painike',
            'launcher.play_desc': 'Liity joukkueeseen omalla puhelimella ja paina nopeusnappia heti, kun tunnistat soivan kappaleen.',
            'launcher.play_cta': 'Avaa /play',
            'launcher.lan_heading': 'Pelaajien osoite lähiverkossa',
            'launcher.lan_hint': 'Varmista, että pelaajien puhelimet ovat samassa Wi-Fi- tai hotspot-verkossa tämän koneen kanssa.',
            'launcher.copy_btn': 'Kopioi osoite',
            'launcher.copied': 'Kopioitu!',
            'launcher.step1': '<strong>1.</strong> Avaa <code>/tv</code> isolle ruudulle ja aktivoi äänet',
            'launcher.step2': '<strong>2.</strong> Avaa <code>/host</code> juontajan laitteella',
            'launcher.step3': '<strong>3.</strong> Tiimit liittyvät osoitteessa <code>/play</code>',

            // TV (/tv)
            'tv.page_title': 'Jeoparty — TV-lähetys',
            'tv.unlock_kicker': 'STUDIO LÄHETYSVALMIINA',
            'tv.unlock_title': 'JEOPARTY — TV-LÄHETYS',
            'tv.unlock_note': 'Varmista, että TV:n tai HDMI-äänilähdön äänenvoimakkuus on päällä ennen lähetyksen käynnistämistä.',
            'tv.unlock_btn': 'KÄYNNISTÄ LÄHETYS & ÄÄNET',
            'tv.unlock_starting': 'Käynnistetään äänimoottoria...',
            'tv.unlock_retry': 'Äänien käynnistys vaatii napsautuksen. Yritä uudelleen.',
            'tv.phase_lobby': 'AULA',
            'tv.phase_board': 'PELILAUTA',
            'tv.phase_clue': 'VIHJE',
            'tv.phase_finished': 'LOPPUTULOKSET',
            'tv.sync_live': 'LIVE',
            'tv.sync_offline': 'EI YHTEYTTÄ',
            'tv.sync_reconnecting': 'YHDISTETÄÄN',
            'tv.audio_ready': 'ÄÄNET VALMIINA',
            'tv.audio_muted': 'ÄÄNET MYKISTETTY',
            'tv.fullscreen': 'Koko näyttö',
            'tv.lobby_kicker': 'SUORA MUSIIKKIVISA',
            'tv.lobby_default_sub': 'Tunnista kappaleet, nappaa pisteet ja hallitse pelilautaa',
            'tv.join_instruction': 'LIITY PELIIN PUHELIMELLA',
            'tv.team_count_one': '1 TIIMI MUKANA',
            'tv.team_count_many': '{n} TIIMIÄ MUKANA',
            'tv.join_qr_hint': 'Skannaa QR-koodi kameralla tai avaa osoite puhelimen selaimessa',
            'tv.lobby_empty': 'Odotetaan tiimejä liittymään peliin yllä olevasta osoitteesta...',
            'tv.lobby_waiting': 'Odotetaan juontajaa käynnistämään peli...',
            'tv.team_ready': 'VALMIINA',
            'tv.dd_badge': 'ERIKOISRUUTU',
            'tv.dd_headline': 'TUPLAPOTTI!',
            'tv.dd_subtext': 'Asetetaan panosta...',
            'tv.dd_wager_range': 'Panosväli: {min} – {max} p',
            'tv.dd_wager_pill': 'TUPLAPOTTI • {wager} p',
            'tv.dd_short_pill': 'TUPLAPOTTI',
            'tv.half_pill': 'PUOLIKAS JAETTU • JÄLJELLÄ {pts} p',
            'tv.status_listen': 'KUUNTELE & PAINA!',
            'tv.status_paused': 'KESKEYTETTY',
            'tv.status_wait_host': 'ODOTA JUONTAJAA...',
            'tv.status_steal_ready': 'RYÖSTÖMAHDOLLISUUS!',
            'tv.status_dd_listen': 'TUPLAPOTTI — KUUNTELE!',
            'tv.buzzed_label': 'VASTAUSVUOROSSA',
            'tv.buzzed_team': '{team} VASTAA!',
            'tv.seconds_unit': 'SEKUNTIA',
            'tv.reveal_kicker': 'OIKEA VASTAUS',
            'tv.finished_kicker': 'PELI PÄÄTTYNYT',
            'tv.finished_title': 'PALKINTOPALLI & LOPPUTULOKSET',
            'tv.judge_full': 'OIKEIN! {team} ({delta})',
            'tv.judge_half': 'PUOLIKAS! {team} ({delta})',
            'tv.judge_wrong': 'VÄÄRIN — {team} ({delta})',
            'tv.scoreboard_empty': 'Ei vielä tiimejä',

            // Play (/play)
            'play.page_title': 'Jeoparty — Tiimin painike',
            'play.join_eyebrow': 'TIIMIN LIITTYMINEN',
            'play.join_subtitle': 'Valitse tiimille nimi ja tunnusväri.',
            'play.team_name_label': 'Tiimin nimi',
            'play.team_name_placeholder': 'Esim. Kultakurkut',
            'play.team_color_label': 'Tiimin väri',
            'play.join_btn': 'LIITY PELIIN!',
            'play.join_connecting': 'Liitytään...',
            'play.join_enter_name': 'Anna tiimille nimi.',
            'play.conn_live': 'Live',
            'play.conn_connecting': 'Yhdistää',
            'play.turn_badge': 'Vuorossa',
            'play.leave_btn': 'Poistu',
            'play.steal_badge': 'Ryöstö: {pts} p',
            'play.wager_badge': 'Panos {wager} p',
            'play.late_badge': 'Myöhästyit +{ms} ms',
            'play.reveal_eyebrow': 'KAPPALE PALJASTETTU',
            'play.reveal_fallback': 'Vastaus paljastettu',
            'play.reveal_gain': 'Teille +{delta} pistettä!',
            'play.reveal_loss': 'Teille {delta} pistettä',
            'play.reveal_neutral': 'Odotetaan paluuta pelilaudalle...',
            'play.finished_eyebrow': 'PELI PÄÄTTYI',
            'play.finished_score': '{score} pistettä',
            'play.finished_winner': 'Voititte Jeopartyn!',
            'play.finished_rank': 'Sijoitus {rank} / {total} tiimistä',
            'play.wait_title': 'ODOTA KAPPALETTA...',
            'play.wait_lobby': 'Odotetaan pelin alkamista...',
            'play.wait_my_turn': 'Teidän vuoronne valita kategoria ja pistearvo!',
            'play.wait_other_turn': 'Juontaja avaa seuraavan kappaleen pian',
            'play.dd_my_title': 'TUPLAPOTTI! SINUN VUOROSI',
            'play.dd_other_title': 'TUPLAPOTTI',
            'play.dd_other_sub': '{team} pelaa tämän laatan',
            'play.dd_wager_set': 'Panos: {wager} p',
            'play.dd_wager_setting': 'Asetetaan panosta...',
            'play.buzzed_me_title': 'SINUN VUOROSI VASTATA!',
            'play.buzzed_me_sub': 'Sano artisti ja kappaleen nimi',
            'play.half_title': 'SAIT +50%! MUUT VOIVAT RYÖSTÄÄ',
            'play.half_wait': 'Odotetaan muita tiimejä',
            'play.locked_title': 'LUKITTU TÄLLÄ KAPPALEELLA',
            'play.locked_sub': 'Et voi painaa uudelleen',
            'play.other_answering': '{team} vastaa...',
            'play.buzzed_other_title': '{team} VASTAA...',
            'play.buzzed_other_sub': 'Odota tuomiota tai ryöstömahdollisuutta',
            'play.buzz_ready_title': 'PAINA!',
            'play.buzz_steal_title': 'PAINA RYÖSTÄÄKSESI!',
            'play.buzz_ready_sub': 'Napauta heti kun tunnistat kappaleen',
            'play.buzz_steal_sub': 'Jäljellä {pts} pistettä',
            'play.buzz_locked_title': 'ODOTA...',
            'play.buzz_locked_sub': 'Painikkeet ovat vielä lukittuina',
            'play.buzz_resume_sub': 'Juontaja jatkaa ryöstövuoroon hetken kuluttua',
            'play.leave_title': 'Poistu / Vaihda tiimiä',
            'play.leave_desc': 'Haluatko palata tiimin valintaan? Voit liittyä uudella tai samalla tiimillä.',
            'play.leave_cancel': 'Jatka peliä',
            'play.leave_confirm': 'Vaihda tiimiä',

            // Host (/host)
            'host.page_title': 'Jeoparty — Juontajan ohjauspaneeli',
            'host.brand_role': 'JUONTAJA',
            'host.conn_ok': 'Yhdistetty',
            'host.conn_wait': 'Yhdistetään...',
            'host.tv_audio_ok': 'TV-äänet päällä',
            'host.tv_audio_warn': 'Aktivoi äänet /tv-ruudulla!',
            'host.phase_lobby': 'Aula',
            'host.phase_board': 'Pelilauta',
            'host.phase_finished': 'Palkintopalli',
            'host.edit_board_btn': 'Muokkaa lautaa',
            'host.reload_board_btn': 'Lataa lauta',
            'host.reset_game_btn': 'Nollaa peli',
            'host.lobby_eyebrow': 'VALMISTELU & AULA',
            'host.lobby_default_sub': 'Tarkista TV-äänet ja tiimit ennen pelilaudan avaamista.',
            'host.start_game_btn': 'ALOITA PELI (AVAA PELILAUTA)',
            'host.readiness_teams': 'Liittyneet tiimit',
            'host.readiness_audio': 'TV-äänet',
            'host.readiness_clues': 'Pelilaudan laattoja',
            'host.teams_count_one': '1 tiimi',
            'host.teams_count_many': '{n} tiimiä',
            'host.audio_ready_val': 'Valmiina (/tv päällä)',
            'host.audio_warn_val': 'Aktivoi /tv-ruudulla!',
            'host.clues_count_val': '{clues} laattaa ({cats} kategoriaa)',
            'host.lobby_teams_heading': 'Mukana olevat tiimit',
            'host.lobby_teams_join_hint': 'Pelaajat liittyvät osoitteessa <code>/play</code>',
            'host.lobby_teams_empty': 'Ei vielä liittyneitä tiimejä. Lisää tiimit oikealta tai pyydä pelaajia liittymään osoitteessa <code>/play</code>.',
            'host.board_all_played': 'Kaikki {total} laattaa pelattu!',
            'host.board_ready_podium': 'Peli on valmis palkintopallia varten.',
            'host.board_go_podium': 'Kaikki pelattu! Siirry palkintopallille',
            'host.board_remaining': 'Jäljellä {rem} / {total} laattaa',
            'host.board_turn': 'Vuorossa:',
            'host.board_pick_tile': 'Valitse laatta pelilaudalta',
            'host.board_click_hint': 'Klikkaa laattaa avataksesi sen TV:ssä',
            'host.board_empty': 'Pelilauta on tyhjä. Tarkista board.json ja paina "Lataa lauta".',
            'host.spoiler_label': 'VASTAUS (VAIN JUONTAJALLE)',
            'host.dd_badge': 'TUPLAPOTTI',
            'host.half_badge': 'Puolikas (+50%) jaettu — jäljellä {pts} p',
            'host.status_daily_double_wager': 'Tuplapotti: Panos',
            'host.status_ready': 'Valmis',
            'host.status_playing': 'Kappale soi',
            'host.status_buzzed': 'Tiimi vastaa',
            'host.status_awaiting_resume': 'Odotetaan ryöstöä',
            'host.status_revealed': 'Vastaus paljastettu',
            'host.result_full': 'Oikein',
            'host.result_half': 'Puolikas (+50%)',
            'host.result_wrong': 'Väärin',
            'host.dd_wager_heading': 'Tuplapotti — Aseta panos',
            'host.dd_team_label': 'Pelaava tiimi',
            'host.dd_wager_label': 'Panos (pisteet)',
            'host.dd_min': 'Minimi',
            'host.dd_max': 'Maksimi',
            'host.dd_lock_btn': 'Lukitse panos',
            'host.audio_heading': 'TV-ääniohjaus',
            'host.audio_playing': 'Soi',
            'host.audio_paused': 'Tauko',
            'host.audio_stopped': 'Pysäytetty',
            'host.audio_play': 'Soita / Jatka',
            'host.audio_pause': 'Tauko',
            'host.audio_restart': 'Alusta',
            'host.audio_stop': 'Seis',
            'host.audio_position': 'Toistokohta',
            'host.audio_skip_chorus': '+15 s (Kertosäe)',
            'host.audio_volume': 'Äänenvoimakkuus',
            'host.dd_start_timer': 'Käynnistä vastausaika',
            'host.buzzers_heading': 'Tiimien painikkeet',
            'host.buzzers_open': 'Auki',
            'host.buzzers_locked': 'Lukittu',
            'host.buzzers_open_btn': 'Avaa painikkeet',
            'host.buzzers_lock_btn': 'Lukitse painikkeet',
            'host.buzzers_clear_btn': 'Peru painallus (ei rangaistusta)',
            'host.buzzers_dd_note': 'Tuplapotti: vain valittu tiimi vastaa tähän laattaan.',
            'host.buzzers_eligible_note': 'Oikeutettuja tiimejä: {ok} / {total}',
            'host.answering_eyebrow': 'VASTAAVA TIIMI',
            'host.timer_label': 'Vastausaika',
            'host.timer_wait': 'Odottaa kelloa',
            'host.judge_full': 'OIKEIN',
            'host.judge_half': 'PUOLIKAS',
            'host.judge_wrong': 'VÄÄRIN',
            'host.steal_eyebrow': 'RYÖSTÖMAHDOLLISUUS',
            'host.steal_left_one': '1 tiimi jäljellä',
            'host.steal_left_many': '{n} tiimiä jäljellä',
            'host.steal_resume_btn': 'JATKA RYÖSTÖÖN (soita & avaa painikkeet)',
            'host.steal_reveal_btn': 'PALJASTA VASTAUS',
            'host.reveal_btn': 'Paljasta vastaus',
            'host.cancel_clue_btn': 'Peruuta laatta',
            'host.back_to_board_btn': 'TAKAISIN PELILAUDALLE',
            'host.finished_eyebrow': 'LOPPUTULOKSET',
            'host.finished_title': 'Palkintopalli',
            'host.finished_back': 'Palaa pelilaudalle',
            'host.finished_new_game': 'Uusi peli',
            'host.finished_empty': 'Ei tiimejä lopputuloksissa.',
            'host.sidebar_teams': 'Tiimit ja pisteet',
            'host.new_team_label': 'Uusi tiimi',
            'host.new_team_placeholder': 'Esim. Kultakurkut',
            'host.add_btn': 'Lisää',
            'host.teams_empty': 'Ei vielä tiimejä.',
            'host.tag_answering': 'VASTAA',
            'host.tag_locked': 'LUKITTU',
            'host.tag_turn': 'VUORO',
            'host.settings_heading': 'Peliasetukset',
            'host.setting_penalty_title': 'Miinuspisteet väärästä vastauksesta',
            'host.setting_penalty_desc': 'Vähentää laatan pistearvon väärästä vastauksesta.',
            'host.setting_timer_title': 'Vastausaika (s)',
            'host.setting_timer_desc': 'Aikaraja painalluksen jälkeen (3–60 s).',
            'host.setting_lang_title': 'Kieli / Language',
            'host.setting_lang_desc': 'Vaihtaa kaikkien ruutujen (TV, juontaja, pelaajat) kielen reaaliajassa.',
            'host.event_log_heading': 'Tapahtumaloki',
            'host.event_log_live': 'Reaaliaikainen',
            'host.event_log_empty': 'Ei vielä tapahtumia.',
            'host.reset_title': 'Nollaa peli',
            'host.reset_desc': 'Valitse haluatko nollata vain pisteet ja pelilaudan, vai poistaa myös kaikki liittyneet tiimit.',
            'host.reset_keep': 'Nollaa pisteet (pidä tiimit)',
            'host.reset_clear': 'Tyhjennä kaikki tiimit',
            'host.edit_team_title': 'Muokkaa tiimiä',
            'host.edit_team_name': 'Tiimin nimi',
            'host.edit_team_score': 'Pisteet',
            'host.edit_team_color': 'Väri',
            'host.confirm_title': 'Vahvista toiminto',

            // Board editor (/host modal)
            'editor.eyebrow': 'PELILAUDAN MUOKKAIN',
            'editor.title': 'Pelilauta & Kappaleet',
            'editor.files_count': '{n} äänitiedostoa',
            'editor.autogen_btn': 'Luo lauta musiikkikansiosta',
            'editor.rescan_btn': 'Skannaa kansiot',
            'editor.board_title_label': 'Laudan otsikko',
            'editor.board_subtitle_label': 'Alaotsikko',
            'editor.board_subtitle_ph': 'Arvaa kappale ja artisti',
            'editor.add_cat_btn': '+ Lisää kategoria',
            'editor.add_row_btn': '+ Lisää pistetaso',
            'editor.saved_boards_btn': 'Tallennetut laudat',
            'editor.saved_boards_btn_count': 'Tallennetut laudat ({n})',
            'editor.import_playlist_btn': 'Tuo soittolista',
            'editor.saved_panel_heading': 'Tallennetut pelilaudat',
            'editor.saved_name_ph': 'Anna tallennukselle nimi (esim. Ysäri-ilta)',
            'editor.save_as_btn': 'Tallenna nimellä',
            'editor.saved_empty': 'Ei vielä tallennettuja lautoja. Anna nimi yllä ja paina "Tallenna nimellä".',
            'editor.saved_meta': '{cats} kat • {clues} laattaa',
            'editor.saved_edit_btn': 'Muokkaa',
            'editor.saved_load_btn': 'Ota käyttöön',
            'editor.saved_delete_btn': 'Poista',
            'editor.playlist_heading': 'Tuo YouTube- tai verkkosoittolista MP3-kategoriaksi',
            'editor.playlist_fetch_btn': 'Hae lista',
            'editor.playlist_cat_label': 'Kategorian nimi',
            'editor.playlist_cat_ph': 'Esim. Suomi-hittejä',
            'editor.playlist_target_label': 'Kohdekategoria',
            'editor.playlist_target_new': 'Luo uusi kategoria',
            'editor.playlist_target_cur': 'Korvaa valittu kategoria',
            'editor.playlist_first5': 'Valitse 5 ensimmäistä',
            'editor.playlist_random5': 'Arvo 5',
            'editor.playlist_clear': 'Tyhjennä',
            'editor.playlist_dl_btn': 'Lataa valitut ({n} MP3)',
            'editor.playlist_cancel_btn': 'Peruuta lataus',
            'editor.delete_clue_btn': 'Poista laatta',
            'editor.audio_source_label': 'Äänitiedosto / lähde',
            'editor.demo_option': 'Sisäinen demo-syntetisaattori (ei tiedostoa)',
            'editor.autofill_btn': 'Täytä artisti & kappale tiedostonimestä',
            'editor.web_fetch_label': 'Hae YouTubesta tai liitä linkki → MP3',
            'editor.web_query_ph': 'Artisti - Kappale tai https://youtube.com/...',
            'editor.web_search_btn': 'Hae',
            'editor.web_dl_btn': 'Lataa MP3',
            'editor.clue_value_label': 'Pistearvo',
            'editor.clue_dd_label': 'Tuplapotti',
            'editor.clue_artist_label': 'Artisti',
            'editor.clue_title_label': 'Kappale',
            'editor.clue_title_ph': 'Kappaleen nimi',
            'editor.clue_year_label': 'Vuosi (valinnainen)',
            'editor.clue_time_label': 'Alku (s) / Loppu (s, tyhjä = koko biisi)',
            'editor.clue_end_ph': 'Koko',
            'editor.clue_hint_label': 'Vihje / juontajan lisätieto',
            'editor.clue_hint_ph': 'Valinnainen vihje juontajalle',
            'editor.preview_label': 'Esikuuntelu (vain juontajan laitteella)',
            'editor.set_start_btn': 'Aseta nykyinen kohta alkuhetkeksi',
            'editor.footer_note': 'Tallennettu pelilauta päivittyy heti tiedostoon <code>data/board.json</code> ja pelinäkymiin.',
            'editor.save_board_btn': 'Tallenna pelilauta',
            'editor.no_clue_selected': 'Ei laattaa valittuna',
            'editor.no_song': 'Ei kappaletta',
            'editor.toast_saved': 'Pelilauta tallennettu ja päivitetty!',
            'editor.toast_reloaded': 'Pelilauta ladattu uudelleen.',
            'editor.toast_named_saved': 'Pelilauta "{name}" tallennettu kirjastoon!',
            'editor.toast_named_edit': 'Ladattiin "{name}" muokkaimeen.',
            'editor.toast_named_loaded': 'Pelilauta "{name}" otettu käyttöön!',
            'editor.toast_named_deleted': 'Tallennettu lauta "{name}" poistettu.',
            'editor.confirm_delete_saved_title': 'Poista tallennettu lauta',
            'editor.confirm_delete_saved_desc': 'Haluatko varmasti poistaa tallennetun pelilaudan "{name}"?',
            'editor.confirm_delete_saved_ok': 'Poista lauta',
            'editor.toast_enter_save_name': 'Anna tallennukselle nimi.'
        },
        en: {
            // Common
            'common.points_short': '{n} pts',
            'common.year_label': 'Year: {year}',
            'common.hint_label': 'Hint: {hint}',
            'common.category_fallback': 'Category',
            'common.unknown_song': 'Unknown track',
            'common.team_fallback': 'Team',
            'common.cancel': 'Cancel',
            'common.close': 'Close',
            'common.save': 'Save',
            'common.delete': 'Delete',
            'common.confirm': 'Confirm',

            // Launcher (/)
            'launcher.page_title': 'Jeoparty — Launcher',
            'launcher.eyebrow': 'Local Network Music Trivia',
            'launcher.subtitle': 'Choose a device role. The TV screen shows the board and plays audio, the host runs the game, and teams buzz in from their phones.',
            'launcher.tv_badge': 'Shared Screen',
            'launcher.tv_title': 'TV Showcase',
            'launcher.tv_desc': 'Game board, live scoreboard, Daily Double effects, and music playback for your TV or projector.',
            'launcher.tv_cta': 'Open /tv',
            'launcher.host_badge': 'Host',
            'launcher.host_title': 'Host Control Console',
            'launcher.host_desc': 'See answers in advance, control audio playback, judge answers, and manage teams in real time.',
            'launcher.host_cta': 'Open /host',
            'launcher.play_badge': 'Players',
            'launcher.play_title': 'Team Buzzer',
            'launcher.play_desc': 'Join a team on your phone and hit the buzzer as soon as you recognize the song.',
            'launcher.play_cta': 'Open /play',
            'launcher.lan_heading': 'Player Join Address (LAN)',
            'launcher.lan_hint': 'Make sure player phones are connected to the same Wi-Fi or mobile hotspot as this computer.',
            'launcher.copy_btn': 'Copy URL',
            'launcher.copied': 'Copied!',
            'launcher.step1': '<strong>1.</strong> Open <code>/tv</code> on the big screen and enable audio',
            'launcher.step2': '<strong>2.</strong> Open <code>/host</code> on the host device',
            'launcher.step3': '<strong>3.</strong> Teams join at <code>/play</code>',

            // TV (/tv)
            'tv.page_title': 'Jeoparty — TV Broadcast',
            'tv.unlock_kicker': 'STUDIO READY TO BROADCAST',
            'tv.unlock_title': 'JEOPARTY — TV SHOWCASE',
            'tv.unlock_note': 'Make sure your TV or HDMI audio output volume is turned up before starting the broadcast.',
            'tv.unlock_btn': 'START BROADCAST & AUDIO',
            'tv.unlock_starting': 'Starting audio engine...',
            'tv.unlock_retry': 'Enabling audio requires a click. Please try again.',
            'tv.phase_lobby': 'LOBBY',
            'tv.phase_board': 'BOARD',
            'tv.phase_clue': 'CLUE',
            'tv.phase_finished': 'FINAL RESULTS',
            'tv.sync_live': 'LIVE',
            'tv.sync_offline': 'OFFLINE',
            'tv.sync_reconnecting': 'CONNECTING',
            'tv.audio_ready': 'AUDIO READY',
            'tv.audio_muted': 'AUDIO MUTED',
            'tv.fullscreen': 'Fullscreen',
            'tv.lobby_kicker': 'LIVE MUSIC TRIVIA',
            'tv.lobby_default_sub': 'Name the track, score points, and control the board',
            'tv.join_instruction': 'JOIN ON YOUR PHONE',
            'tv.team_count_one': '1 TEAM JOINED',
            'tv.team_count_many': '{n} TEAMS JOINED',
            'tv.join_qr_hint': 'Scan the QR code with your camera or open the address in your phone browser',
            'tv.lobby_empty': 'Waiting for teams to join using the address above...',
            'tv.lobby_waiting': 'Waiting for the host to start the game...',
            'tv.team_ready': 'READY',
            'tv.dd_badge': 'SPECIAL TILE',
            'tv.dd_headline': 'DAILY DOUBLE!',
            'tv.dd_subtext': 'Setting wager...',
            'tv.dd_wager_range': 'Wager range: {min} – {max} pts',
            'tv.dd_wager_pill': 'DAILY DOUBLE • {wager} pts',
            'tv.dd_short_pill': 'DAILY DOUBLE',
            'tv.half_pill': 'HALF AWARDED • {pts} pts LEFT',
            'tv.status_listen': 'LISTEN & BUZZ!',
            'tv.status_paused': 'PAUSED',
            'tv.status_wait_host': 'WAIT FOR HOST...',
            'tv.status_steal_ready': 'STEAL OPPORTUNITY!',
            'tv.status_dd_listen': 'DAILY DOUBLE — LISTEN!',
            'tv.buzzed_label': 'ANSWERING NOW',
            'tv.buzzed_team': '{team} BUZZED IN!',
            'tv.seconds_unit': 'SECONDS',
            'tv.reveal_kicker': 'CORRECT ANSWER',
            'tv.finished_kicker': 'GAME OVER',
            'tv.finished_title': 'PODIUM & FINAL STANDINGS',
            'tv.judge_full': 'CORRECT! {team} ({delta})',
            'tv.judge_half': 'HALF! {team} ({delta})',
            'tv.judge_wrong': 'WRONG — {team} ({delta})',
            'tv.scoreboard_empty': 'No teams yet',

            // Play (/play)
            'play.page_title': 'Jeoparty — Team Buzzer',
            'play.join_eyebrow': 'TEAM JOIN',
            'play.join_subtitle': 'Choose a team name and color.',
            'play.team_name_label': 'Team Name',
            'play.team_name_placeholder': 'e.g. Soundwaves',
            'play.team_color_label': 'Team Color',
            'play.join_btn': 'JOIN GAME!',
            'play.join_connecting': 'Joining...',
            'play.join_enter_name': 'Please enter a team name.',
            'play.conn_live': 'Live',
            'play.conn_connecting': 'Connecting',
            'play.turn_badge': 'Your Turn',
            'play.leave_btn': 'Leave',
            'play.steal_badge': 'Steal: {pts} pts',
            'play.wager_badge': 'Wager {wager} pts',
            'play.late_badge': 'Too late +{ms} ms',
            'play.reveal_eyebrow': 'TRACK REVEALED',
            'play.reveal_fallback': 'Answer revealed',
            'play.reveal_gain': '+{delta} points for your team!',
            'play.reveal_loss': '{delta} points for your team',
            'play.reveal_neutral': 'Waiting to return to the board...',
            'play.finished_eyebrow': 'GAME OVER',
            'play.finished_score': '{score} points',
            'play.finished_winner': 'You won Jeoparty!',
            'play.finished_rank': 'Rank #{rank} of {total} teams',
            'play.wait_title': 'WAIT FOR TRACK...',
            'play.wait_lobby': 'Waiting for the game to start...',
            'play.wait_my_turn': 'Your turn to pick a category and point value!',
            'play.wait_other_turn': 'Host will open the next track soon',
            'play.dd_my_title': 'DAILY DOUBLE! YOUR TURN',
            'play.dd_other_title': 'DAILY DOUBLE',
            'play.dd_other_sub': '{team} is playing this tile',
            'play.dd_wager_set': 'Wager: {wager} pts',
            'play.dd_wager_setting': 'Setting wager...',
            'play.buzzed_me_title': 'YOUR TURN TO ANSWER!',
            'play.buzzed_me_sub': 'Name the artist and song title',
            'play.half_title': 'GOT +50%! OTHERS CAN STEAL',
            'play.half_wait': 'Waiting for other teams',
            'play.locked_title': 'LOCKED OUT ON THIS TRACK',
            'play.locked_sub': 'You cannot buzz in again',
            'play.other_answering': '{team} is answering...',
            'play.buzzed_other_title': '{team} ANSWERING...',
            'play.buzzed_other_sub': 'Wait for ruling or steal opportunity',
            'play.buzz_ready_title': 'BUZZ!',
            'play.buzz_steal_title': 'BUZZ TO STEAL!',
            'play.buzz_ready_sub': 'Tap as soon as you recognize the song',
            'play.buzz_steal_sub': '{pts} points remaining',
            'play.buzz_locked_title': 'WAIT...',
            'play.buzz_locked_sub': 'Buzzers are currently locked',
            'play.buzz_resume_sub': 'Host will reopen for steals shortly',
            'play.leave_title': 'Leave / Switch Team',
            'play.leave_desc': 'Return to team setup? You can rejoin the same team or create a new one.',
            'play.leave_cancel': 'Stay in Game',
            'play.leave_confirm': 'Switch Team',

            // Host (/host)
            'host.page_title': 'Jeoparty — Host Control Console',
            'host.brand_role': 'HOST',
            'host.conn_ok': 'Connected',
            'host.conn_wait': 'Connecting...',
            'host.tv_audio_ok': 'TV Audio Ready',
            'host.tv_audio_warn': 'Enable audio on /tv!',
            'host.phase_lobby': 'Lobby',
            'host.phase_board': 'Board',
            'host.phase_finished': 'Podium',
            'host.edit_board_btn': 'Edit Board',
            'host.reload_board_btn': 'Reload Board',
            'host.reset_game_btn': 'Reset Game',
            'host.lobby_eyebrow': 'SETUP & LOBBY',
            'host.lobby_default_sub': 'Check TV audio and teams before opening the game board.',
            'host.start_game_btn': 'START GAME (OPEN BOARD)',
            'host.readiness_teams': 'Joined Teams',
            'host.readiness_audio': 'TV Audio',
            'host.readiness_clues': 'Board Tiles',
            'host.teams_count_one': '1 team',
            'host.teams_count_many': '{n} teams',
            'host.audio_ready_val': 'Ready (/tv active)',
            'host.audio_warn_val': 'Enable on /tv!',
            'host.clues_count_val': '{clues} clues ({cats} categories)',
            'host.lobby_teams_heading': 'Joined Teams',
            'host.lobby_teams_join_hint': 'Players join at <code>/play</code>',
            'host.lobby_teams_empty': 'No teams yet. Add teams on the right or have players join at <code>/play</code>.',
            'host.board_all_played': 'All {total} clues played!',
            'host.board_ready_podium': 'Game is ready for the podium.',
            'host.board_go_podium': 'All played! Go to Podium',
            'host.board_remaining': '{rem} / {total} clues left',
            'host.board_turn': 'Turn:',
            'host.board_pick_tile': 'Select a tile from the board',
            'host.board_click_hint': 'Click a tile to open it on the TV',
            'host.board_empty': 'Board is empty. Check board.json and click "Reload Board".',
            'host.spoiler_label': 'ANSWER (HOST ONLY)',
            'host.dd_badge': 'DAILY DOUBLE',
            'host.half_badge': 'Half (+50%) awarded — {pts} pts left',
            'host.status_daily_double_wager': 'Daily Double: Wager',
            'host.status_ready': 'Ready',
            'host.status_playing': 'Playing',
            'host.status_buzzed': 'Team Answering',
            'host.status_awaiting_resume': 'Awaiting Steal',
            'host.status_revealed': 'Answer Revealed',
            'host.result_full': 'Correct',
            'host.result_half': 'Half (+50%)',
            'host.result_wrong': 'Wrong',
            'host.dd_wager_heading': 'Daily Double — Set Wager',
            'host.dd_team_label': 'Playing Team',
            'host.dd_wager_label': 'Wager (points)',
            'host.dd_min': 'Min',
            'host.dd_max': 'Max',
            'host.dd_lock_btn': 'Lock Wager',
            'host.audio_heading': 'TV Audio Remote',
            'host.audio_playing': 'Playing',
            'host.audio_paused': 'Paused',
            'host.audio_stopped': 'Stopped',
            'host.audio_play': 'Play / Resume',
            'host.audio_pause': 'Pause',
            'host.audio_restart': 'Restart',
            'host.audio_stop': 'Stop',
            'host.audio_position': 'Playback Position',
            'host.audio_skip_chorus': '+15 s (Chorus)',
            'host.audio_volume': 'Volume',
            'host.dd_start_timer': 'Start Answer Timer',
            'host.buzzers_heading': 'Team Buzzers',
            'host.buzzers_open': 'Open',
            'host.buzzers_locked': 'Locked',
            'host.buzzers_open_btn': 'Open Buzzers',
            'host.buzzers_lock_btn': 'Lock Buzzers',
            'host.buzzers_clear_btn': 'Clear Buzz (no penalty)',
            'host.buzzers_dd_note': 'Daily Double: only the selected team answers this tile.',
            'host.buzzers_eligible_note': 'Eligible teams: {ok} / {total}',
            'host.answering_eyebrow': 'ANSWERING TEAM',
            'host.timer_label': 'Answer Timer',
            'host.timer_wait': 'Waiting for timer',
            'host.judge_full': 'CORRECT',
            'host.judge_half': 'HALF',
            'host.judge_wrong': 'WRONG',
            'host.steal_eyebrow': 'STEAL OPPORTUNITY',
            'host.steal_left_one': '1 team left',
            'host.steal_left_many': '{n} teams left',
            'host.steal_resume_btn': 'RESUME FOR STEAL (play & open buzzers)',
            'host.steal_reveal_btn': 'REVEAL ANSWER',
            'host.reveal_btn': 'Reveal Answer',
            'host.cancel_clue_btn': 'Cancel Tile',
            'host.back_to_board_btn': 'BACK TO BOARD',
            'host.finished_eyebrow': 'FINAL STANDINGS',
            'host.finished_title': 'Podium',
            'host.finished_back': 'Back to Board',
            'host.finished_new_game': 'New Game',
            'host.finished_empty': 'No teams in final standings.',
            'host.sidebar_teams': 'Teams & Scores',
            'host.new_team_label': 'New Team',
            'host.new_team_placeholder': 'e.g. Soundwaves',
            'host.add_btn': 'Add',
            'host.teams_empty': 'No teams yet.',
            'host.tag_answering': 'ANSWERING',
            'host.tag_locked': 'LOCKED',
            'host.tag_turn': 'TURN',
            'host.settings_heading': 'Game Settings',
            'host.setting_penalty_title': 'Negative points for wrong answer',
            'host.setting_penalty_desc': 'Deducts tile point value on a wrong answer.',
            'host.setting_timer_title': 'Answer timer (s)',
            'host.setting_timer_desc': 'Time limit after buzzing in (3–60 s).',
            'host.setting_lang_title': 'Language / Kieli',
            'host.setting_lang_desc': 'Switches language live across TV, host, and player screens.',
            'host.event_log_heading': 'Event Log',
            'host.event_log_live': 'Real-time',
            'host.event_log_empty': 'No events yet.',
            'host.reset_title': 'Reset Game',
            'host.reset_desc': 'Choose whether to reset only scores and board progress, or clear all teams as well.',
            'host.reset_keep': 'Reset Scores (Keep Teams)',
            'host.reset_clear': 'Clear All Teams',
            'host.edit_team_title': 'Edit Team',
            'host.edit_team_name': 'Team Name',
            'host.edit_team_score': 'Score',
            'host.edit_team_color': 'Color',
            'host.confirm_title': 'Confirm Action',

            // Board editor (/host modal)
            'editor.eyebrow': 'BOARD EDITOR',
            'editor.title': 'Board & Tracks',
            'editor.files_count': '{n} audio files',
            'editor.autogen_btn': 'Generate from music/',
            'editor.rescan_btn': 'Rescan Folders',
            'editor.board_title_label': 'Board Title',
            'editor.board_subtitle_label': 'Subtitle',
            'editor.board_subtitle_ph': 'Guess the song and artist',
            'editor.add_cat_btn': '+ Add Category',
            'editor.add_row_btn': '+ Add Row',
            'editor.saved_boards_btn': 'Saved Boards',
            'editor.saved_boards_btn_count': 'Saved Boards ({n})',
            'editor.import_playlist_btn': 'Import Playlist',
            'editor.saved_panel_heading': 'Saved Boards',
            'editor.saved_name_ph': 'Enter a name for this board (e.g. 90s Night)',
            'editor.save_as_btn': 'Save As',
            'editor.saved_empty': 'No saved boards yet. Enter a name above and click "Save As".',
            'editor.saved_meta': '{cats} cat • {clues} clues',
            'editor.saved_edit_btn': 'Edit',
            'editor.saved_load_btn': 'Activate',
            'editor.saved_delete_btn': 'Delete',
            'editor.playlist_heading': 'Import YouTube or web playlist as an MP3 category',
            'editor.playlist_fetch_btn': 'Fetch List',
            'editor.playlist_cat_label': 'Category Name',
            'editor.playlist_cat_ph': 'e.g. 90s Hits',
            'editor.playlist_target_label': 'Target Category',
            'editor.playlist_target_new': 'Create new category',
            'editor.playlist_target_cur': 'Replace selected category',
            'editor.playlist_first5': 'Pick First 5',
            'editor.playlist_random5': 'Pick Random 5',
            'editor.playlist_clear': 'Clear',
            'editor.playlist_dl_btn': 'Download Selected ({n} MP3)',
            'editor.playlist_cancel_btn': 'Cancel Download',
            'editor.delete_clue_btn': 'Delete Tile',
            'editor.audio_source_label': 'Audio File / Source',
            'editor.demo_option': 'Built-in demo synth (no file)',
            'editor.autofill_btn': 'Autofill artist & title from filename',
            'editor.web_fetch_label': 'Search YouTube or paste link → MP3',
            'editor.web_query_ph': 'Artist - Song or https://youtube.com/...',
            'editor.web_search_btn': 'Search',
            'editor.web_dl_btn': 'Download MP3',
            'editor.clue_value_label': 'Point Value',
            'editor.clue_dd_label': 'Daily Double',
            'editor.clue_artist_label': 'Artist',
            'editor.clue_title_label': 'Song Title',
            'editor.clue_title_ph': 'Song title',
            'editor.clue_year_label': 'Year (optional)',
            'editor.clue_time_label': 'Start (s) / End (s, blank = full track)',
            'editor.clue_end_ph': 'Full',
            'editor.clue_hint_label': 'Hint / Host Note',
            'editor.clue_hint_ph': 'Optional host hint',
            'editor.preview_label': 'Preview (host device only)',
            'editor.set_start_btn': 'Set current position as start time',
            'editor.footer_note': 'Saved board updates <code>data/board.json</code> and all connected screens immediately.',
            'editor.save_board_btn': 'Save Board',
            'editor.no_clue_selected': 'No tile selected',
            'editor.no_song': 'No track',
            'editor.toast_saved': 'Game board saved and updated!',
            'editor.toast_reloaded': 'Board reloaded from disk.',
            'editor.toast_named_saved': 'Board "{name}" saved to library!',
            'editor.toast_named_edit': 'Loaded "{name}" into editor.',
            'editor.toast_named_loaded': 'Board "{name}" is now active!',
            'editor.toast_named_deleted': 'Deleted saved board "{name}".',
            'editor.confirm_delete_saved_title': 'Delete Saved Board',
            'editor.confirm_delete_saved_desc': 'Are you sure you want to delete the saved board "{name}"?',
            'editor.confirm_delete_saved_ok': 'Delete Board',
            'editor.toast_enter_save_name': 'Please enter a name for the saved board.'
        }
    };

    var listeners = [];
    var currentLang = 'fi';

    function normalizeLang(raw) {
        var s = String(raw || '').trim().toLowerCase();
        return VALID_LANGS.indexOf(s) !== -1 ? s : null;
    }

    function loadInitialLang() {
        try {
            var stored = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
            var norm = normalizeLang(stored);
            if (norm) return norm;
        } catch (_err) {
            // Ignore storage restrictions
        }
        return 'fi';
    }

    currentLang = loadInitialLang();

    function t(key, vars) {
        var dict = DICTS[currentLang] || DICTS.fi;
        var text = Object.prototype.hasOwnProperty.call(dict, key)
            ? dict[key]
            : (Object.prototype.hasOwnProperty.call(DICTS.fi, key) ? DICTS.fi[key] : key);
        if (vars && typeof vars === 'object') {
            Object.keys(vars).forEach(function (k) {
                text = text.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
            });
        }
        return text;
    }

    function applyDom(root) {
        var scope = root || document;
        if (!scope || !scope.querySelectorAll) return;

        document.documentElement.lang = currentLang;

        var titleEl = document.querySelector('title[data-i18n]');
        if (titleEl) {
            document.title = t(titleEl.getAttribute('data-i18n'));
        }

        scope.querySelectorAll('[data-i18n]').forEach(function (node) {
            if (node.tagName === 'TITLE') return;
            var key = node.getAttribute('data-i18n');
            if (key) node.textContent = t(key);
        });

        scope.querySelectorAll('[data-i18n-html]').forEach(function (node) {
            var key = node.getAttribute('data-i18n-html');
            if (key) node.innerHTML = t(key);
        });

        scope.querySelectorAll('[data-i18n-placeholder]').forEach(function (node) {
            var key = node.getAttribute('data-i18n-placeholder');
            if (key) node.setAttribute('placeholder', t(key));
        });

        scope.querySelectorAll('[data-i18n-title]').forEach(function (node) {
            var key = node.getAttribute('data-i18n-title');
            if (key) node.setAttribute('title', t(key));
        });

        scope.querySelectorAll('[data-lang-btn]').forEach(function (btn) {
            var active = btn.getAttribute('data-lang-btn') === currentLang;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function setLang(nextLang, opts) {
        var norm = normalizeLang(nextLang);
        if (!norm) return currentLang;
        var changed = norm !== currentLang;
        currentLang = norm;
        try {
            if (global.localStorage) {
                global.localStorage.setItem(STORAGE_KEY, currentLang);
            }
        } catch (_err) {
            // Ignore
        }
        applyDom(document);
        if (changed || (opts && opts.force)) {
            listeners.forEach(function (fn) {
                try {
                    fn(currentLang);
                } catch (_err) {
                    // Ignore listener errors
                }
            });
        }
        return currentLang;
    }

    function getLang() {
        return currentLang;
    }

    function formatLocale() {
        return currentLang === 'en' ? 'en-US' : 'fi-FI';
    }

    function onChange(fn) {
        if (typeof fn === 'function' && listeners.indexOf(fn) === -1) {
            listeners.push(fn);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            applyDom(document);
        });
    } else {
        applyDom(document);
    }

    global.JeopartyI18n = {
        t: t,
        getLang: getLang,
        setLang: setLang,
        applyDom: applyDom,
        formatLocale: formatLocale,
        onChange: onChange
    };
})(window);
