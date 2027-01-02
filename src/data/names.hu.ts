/**
 * The content's text in Hungarian, keyed by id: `content.ts` lays it over the data as the page
 * loads, when the language is Hungarian. Engines keep their proper names (`locomotives` has only
 * the line under the name); town names and names a player gave are never here. The wording follows
 * the UI workshop's mock wherever it has the term.
 */
export interface NamedText {
  name: string;
}
export interface FlavouredText extends NamedText {
  flavor: string;
}

export const HU_NAMES = {
  /** the line under a locomotive's name (`LocoDef.era`); the name is the engine's own */
  locomotives: {
    rocket: {
      era: '1829, a Rainhilli verseny győztese. A mozdony, amely bebizonyította a vasutat.',
    },
    mav490: {
      era: 'Az 1900-as évek elejének magyar 760 mm-es szertartályos mozdonya, 142 készült. A keskeny nyomtáv igáslova, és egy ma is jár a Gyermekvasúton.',
    },
    orenstein_koppel: {
      era: 'Orenstein & Koppel 0-4-0 tábori mozdony 600 mm-es pályára. 366-os gyári szám, 1899, húsz lóerő; a budapesti irodán át került egy nagymágócsi birtokra.',
    },
    bm50: { era: 'Az 1960-as évek magyar bányadízele. Ötven lóerő, lépésben.' },
    muki: { era: 'MD-40 bánya- és erdei dízel, a magyar keskeny nyomtáv kis mozdonya.' },
    c50: {
      era: 'Az 1950-es évek magyar 760 mm-es keskeny nyomtávú dízele, százszámra épült erdei és mezőgazdasági vasutaknak.',
    },
    maint_loco_narrow: {
      era: 'Kicsi, sárga munkadízel a keskeny nyomtávra. Lassú, olcsó, a javítókocsi tolására épült.',
    },
    maint_loco_narrow_cab: {
      era: 'Zárt fülkés sárga munkadízel a keskeny nyomtávra. Gyorsabb és erősebb a nyitott fülkés kicsinél.',
    },
    maint_loco_branch: {
      era: 'Sárga munkadízel, amely a karbantartó kocsit húzza a vonalon. Lassú és olcsó.',
    },
    adler: { era: '1835, Nürnberg és Fürth között. Németország első vasúti mozdonya.' },
    john_bull: { era: '1831, Camden & Amboy. Egy évszázadot futott, és ma is gőzt ad.' },
    mav375: {
      era: '1907-es magyar mellékvonali szertartályos mozdony. Százával épült, tucatnyi megmaradt.',
    },
    general: { era: '1855-ös Western & Atlantic 4-4-0, a Nagy Mozdonyüldözés sztárja.' },
    jupiter: {
      era: '1868-as Central Pacific 4-4-0; a Promontory Summitnél találkozott a Union Pacifickel.',
    },
    mav424: { era: '1924-es magyar vegyes forgalmú 4-8-0, a Bivaly. 1958-ig gyártották.' },
    k4s: { era: '1914-es Pennsylvania Railroad Pacific, negyven évig a gyorsvonatok alapgépe.' },
    drg01: { era: '1926-os német egységes gyorsvonati Pacific. Fekete, piros kerekek, 130 km/h.' },
    flying_scotsman: {
      era: '1923-as LNER A3. Az első gőzmozdony, amelynél hivatalosan 100 mérföld/órát mértek.',
    },
    daylight: {
      era: '1941-es Southern Pacific GS-4, a Coast Daylight narancs-piros áramvonalasa.',
    },
    mallard: { era: '1938-as LNER A4. 126 mérföld/óra: a valaha mért leggyorsabb gőzmozdony.' },
    big_boy: {
      era: '1941-es Union Pacific 4-8-8-4. Csuklós óriás, hogy tehervonatokat vonszoljon át a Wasatch-hegységen.',
    },
    sw1: { era: '1939-es hatszáz lóerős tolatómozdony. Egy nemzedék rendezőpályás kecskéje.' },
    class08: {
      era: '1952-es brit tolatómozdony, csaknem ezer készült. Lassú, fáradhatatlan, mindenütt ott van.',
    },
    m62: {
      era: '1965-ös szovjet tehervonati dízel, az egész keleti blokkba exportálták. Hangos és hűséges.',
    },
    f7: { era: '1949-es buldogorrú kabinos egység. Az amerikai vasút arca.' },
    sd40: {
      era: '1972-es hattengelyes univerzális mozdony. Csaknem négyezer készült, sok ma is jár.',
    },
    deltic: {
      era: '1961-es keleti parti gyorsvonati gép két ellendugattyús Napier-motorral. Visít.',
    },
    dda40x: { era: '1969-es Union Pacific kétmotoros óriás, a valaha épített legerősebb dízel.' },
    kando_v40: {
      era: '1932-es magyar fázisváltós villamos mozdony Kandó Kálmántól, az 50 Hz-es vontatás úttörője.',
    },
    v63: { era: '1975-ös magyar hattengelyes Gigant, a MÁV nehéz tehervonati villanymozdonya.' },
    crocodile: {
      era: '1919-es gotthardi tehervonati villanymozdony csuklós orrokkal. Összetéveszthetetlen.',
    },
    taurus: { era: '2000-es Siemens univerzális villanymozdony, amely induláskor skálát énekel.' },
    re460: { era: '1991-es svájci Lok 2000, a Bahn 2000 program reklámmozdonya.' },
    gg1: {
      era: '1934-es, Raymond Loewy formázta pennsylvaniai villanymozdony. Ötven év szolgálat.',
    },
    j94: {
      era: '1943, Hunslet Austerity tolatómozdony. Rendezőpálya, rövid utak, szerkocsi nélkül.',
    },
    black_five: { era: '1934, Stanier vegyes forgalmú 4-6-0. Bárhová elment, bármit elhúzott.' },
    nine_f: {
      era: '1954, öt kapcsolt tengelyes nehéz tehervonati gép. Az utolsó Nagy-Britanniában épült gőzmozdonysorozat.',
    },
    gmam: {
      era: '1953, Beyer-Garratt csuklós. Két gépegység, köztük felfüggesztett kazán: nagy erő könnyű síneken.',
    },
    tgv: {
      era: '1981, az első forgalomba állt nagysebességű szerelvény. Nagysebességű pálya és nagyfeszültségű vezeték kell, hogy kifusson.',
    },
    ice1: { era: '1991, Németország első nagysebességű szerelvénye. Többáramnemű motorkocsi.' },
    mk48: { era: 'Magyar keskeny nyomtávú dízel-hidraulikus mozdony.' },
    transrapid: {
      era: '2004, Sanghaj. Se kerék, se felsővezeték: a pályáján lebeg, és 431 km/h-val száguld.',
    },
    scmaglev: {
      era: '2013, Japán. Kocsihosszúságú orr egy szupravezetős vonaton, amely 603 km/h-ig jutott.',
    },
    hyperloop_pod: {
      era: 'Zárt kapszula egy légritkított csőben, ahol nincs, amit maga előtt tolnia kellene.',
    },
    mk45: { era: '1958, dízel-hidraulikus mozdony Magyarország gyermek- és erdei vasútjaira.' },
    nklj_aeg: {
      era: '1921, AEG rudazatos villamos mozdony a svéd 891 mm-es Nordmark-Klarälven vonalra. Kicsi, de húzza az ércet.',
    },
    br45: {
      era: '1937, német 2-10-2, a Reichsbahn legerősebb gőzöse, 2000 tonnás érccsatokhoz építve.',
    },
    e94: {
      era: '1940, német nehéz tehervonati villamos, a zöld krokodil: két orr a forgóvázakon, köztük a fülke.',
    },
    sd70ace: {
      era: '2004, hattengelyes váltakozó áramú tolató-vonali mozdony, a BNSF és a Union Pacific mai arca.',
    },
    '2te10v': {
      era: '1975, szovjet kétszekciós tehervonati dízel: két fülkés egység háttal összekapcsolva.',
    },
    e499: {
      era: '1953, Škoda gyorsvonati villamos a csehszlovák 3 kV-os vonalakra. Mindenki Bobinának hívja.',
    },
    aem7: {
      era: '1978, svéd tervezésű villamos a Northeast Corridorra. A Kenyérpirító harminc évig 200 km/h-val futott.',
    },
    dmir_yellowstone: {
      era: '1941, Duluth, Missabe & Iron Range 2-8-8-4. Vasérc-szerelvényeket vontatott a Felső-tó kikötőibe.',
    },
    little_joe: {
      era: '1946-os General Electric 2-D+D-2, a Szovjetuniónak épült, de sosem jutott el oda. A Milwaukee Road tizenkettőt vett át, és Sztálinról nevezte el őket.',
    },
    atomic_loco: {
      era: 'Az 1950-es évek, Szovjetunió: a saját reaktora köré tervezett mozdony, sosem épült meg. Maga termeli az áramát: nem kell neki vezeték, szén, víz, csak fűtőrúd.',
    },
  },
  wagons: {
    container_flat: {
      name: 'Konténerszállító pőrekocsi',
      era: 'Sima rakfelület sarokzárakkal. A konténer kirakodás nélkül kerül teherautóról vonatra.',
    },
    sliding_van: {
      name: 'Tolófalú fedett kocsi',
      era: 'Az egész oldala eltolható, így a targonca minden raklapot elér.',
    },
    coil_wagon: {
      name: 'Tekercsszállító kocsi',
      era: 'A padló teknői nem engedik elgurulni a feltekert acélt.',
    },
    fuel_tanker: {
      name: 'Forgóvázas tartálykocsi',
      era: 'Hosszú hegesztett tartály két forgóvázon, vonatnyi olajhoz.',
    },
    modern_coach: {
      name: 'Gyorsvonati személykocsi',
      era: 'Acél kocsiszekrény, széles ablakok, ajtók mindkét végén.',
    },
    narrow_diesel_coach: {
      name: 'Keskeny nyomtávú termes kocsi',
      era: 'Zárt, forgóvázas termes kocsi a keskeny nyomtávra. Tizenhat ülés, huzat nélkül.',
    },
    narrow_hopper: {
      name: 'Keskeny forgóvázas garatos kocsi',
      era: 'Acél garatos kocsi forgóvázakon, a legélesebb ívben is viszi az ércet.',
    },
    cement_silo: { name: 'Silókocsi', era: 'Zárt siló, felülről töltik, levegővel ürítik.' },
    intermodal_flat: {
      name: 'Intermodális pőrekocsi',
      era: 'Hosszú rakfelület konténereknek és közúti pótkocsiknak.',
    },
    heavy_tanker: {
      name: 'Nehéz tartálykocsi',
      era: 'A legnagyobb tartály, ami az űrszelvénybe belefér. Fővonal kell alá.',
    },
    flask_wagon: {
      name: 'Urántartályos kocsi',
      era: 'Urán lezárt tartályokban, leláncolva és kétszer megszámolva.',
    },
    reactor_cask_wagon: {
      name: 'Fűtőelem-szállító kocsi',
      era: 'Egyetlen vastag acéltartály a fűtőrudaknak. A súlya nagy része a fal.',
    },
    heavy_water_tanker: {
      name: 'Nehézvíz-tartálykocsi',
      era: 'A víznél nehezebb víz, leplombált, dupla falú tartályban.',
    },
    sleeping_car: {
      name: 'Hálókocsi',
      era: 'Ággyá hajtható fülkék. Este felszállsz, reggelre megérkezel.',
    },
    double_deck_coach: {
      name: 'Emeletes személykocsi',
      era: 'Két szintnyi ülés egy kocsi hosszában.',
    },
    panorama_coach: {
      name: 'Panorámakocsi',
      era: 'A tetőbe felfutó ablakok, és mindegyikkel szemben egy ülés.',
    },
    mail_van: {
      name: 'Postakocsi',
      era: 'Csomagok és levelek, menet közben válogatva, elsőként a peronon.',
    },
    transrapid_car: {
      name: 'Transrapid kocsi',
      era: 'Hosszú, csendes szalonkocsi, amely sosem érinti a pályát.',
    },
    scmaglev_car: {
      name: 'L0 kocsi',
      era: 'Rövid, keskeny, kis ablakos utaskocsi: előbb a sebesség, aztán a hely.',
    },
    maglev_freight: {
      name: 'Maglev teherkocsi',
      era: 'Sima, zárt kocsi sietős, könnyű áruknak.',
    },
    hyperloop_car: {
      name: 'Kapszulakocsi',
      era: 'Ülések egy ablakos héjban. A kilátás a cső belseje.',
    },
    hyperloop_freight: {
      name: 'Teherkapszula',
      era: 'Ablaktalan héj a könnyű árunak, amely nem várhat.',
    },
    water_cart: { name: 'Fa vizeskocsi', era: 'Hordó egy kereten. Csöpög, de gurul.' },
    wood_hopper: {
      name: 'Fa garatos kocsi',
      era: 'Nyitott, nyitható fenekű garatos kocsi. Kő, szén, bármi.',
    },
    flatbed: { name: 'Pőrekocsi', era: 'Rakoncás pőrekocsi. Nappal rönk, éjjel széna.' },
    riveted_tank: {
      name: 'Szegecselt tartálykocsi',
      era: 'Kétdómos tartálykocsi. A közelében tilos a dohányzás.',
    },
    steel_hopper: { name: 'Acél garatos kocsi', era: 'Sajtolt acél garatos kocsi, két rekesszel.' },
    bolster_flat: {
      name: 'Forgózsámolyos pőrekocsi',
      era: 'Kétforgózsámolyos pőrekocsi hosszú rakományhoz.',
    },
    welded_tank: {
      name: 'Hegesztett tartálykocsi',
      era: 'Egyetlen hegesztett tartály, kétszer annyi folyadék.',
    },
    bathtub: { name: 'Kádas nyitott kocsi', era: 'Forgatva ürített nyitott kocsi szénvonatokhoz.' },
    bulkhead_flat: {
      name: 'Homlokfalas pőrekocsi',
      era: 'A homlokfalak a helyén tartják a rakományt.',
    },
    pressure_tank: {
      name: 'Nyomástartó tartálykocsi',
      era: 'Szigetelt nyomástartó edény hat tengelyen.',
    },
    dump_hopper: {
      name: 'Fenékürítős garatos kocsi',
      era: 'Sűrített levegős ajtók, másodpercek alatt ürül.',
    },
    heavy_flat: {
      name: 'Nehéz pőrekocsi',
      era: 'Mélyített rakfelületű kocsi a rakományokhoz, amelyeket más nem visz el.',
    },
    wooden_coach: {
      name: 'Fa személykocsi',
      era: 'Padok és egy kályha. Huzatos, de beviszi az embereket a városba.',
    },
    steel_coach: {
      name: 'Acél személykocsi',
      era: 'Szegecselt acél kocsiszekrény rendes ablakokkal.',
    },
    pullman: { name: 'Pullman-kocsi', era: 'Bársony, sárgaréz és étkezőszalon.' },
    brake_van: {
      name: 'Fékezőkocsi',
      era: 'Fékező kocsi a vonat végén. Veranda, kályha, kézifék.',
    },
    boxcar: {
      name: 'Deszkás fedett kocsi',
      era: 'Fedett teherkocsi. Szárazon tartja a gabonát, egyenesen a fát.',
    },
    coal_cart: {
      name: 'Szeneskocsi',
      era: 'Pótszéntartó gőzmozdonyhoz. Bármi más mögött holtsúly.',
    },
    fuel_cart: {
      name: 'Üzemanyagkocsi',
      era: 'Dízelhez kötött üzemanyagtartály. Bármi más mögött holtsúly.',
    },
    battery_cart: {
      name: 'Akkumulátorkocsi',
      era: 'Akkumulátorok, amelyekkel a villanymozdony a vezeték végén túl is fut. Bármi más mögött holtsúly.',
    },
    mine_tub: { name: 'Csille', era: 'Acélcsille négy kis keréken, kézzel billentik.' },
    narrow_tank: {
      name: 'Keskeny tartálykocsi',
      era: 'Rövid hordós tartálykocsi a keskeny nyomtávra.',
    },
    narrow_box: {
      name: 'Keskeny fedett kocsi',
      era: 'Fedett kocsi gabonának és árunak a keskeny nyomtávon.',
    },
    narrow_coach: { name: 'Keskeny személykocsi', era: 'Nyitott peronos személykocsi fapadokkal.' },
    maint_wagon_narrow: {
      name: 'Keskeny karbantartó kocsi',
      era: 'Kavics, talpfa és javítóbrigád egy sárga garatkocsiban. Rendben tartja a keskeny nyomtávot.',
    },
    maint_wagon_branch: {
      name: 'Karbantartó kocsi',
      era: 'Sárga kavicsszóró kocsi javítóbrigáddal. A mellékvonaltól a törzsvonalig javítja a kopott pályát.',
    },
    mow_crane_car: {
      name: 'Darus pályakocsi',
      era: 'Kis fülke, rakfelület és emelőkar. Könnyű, és gyorsabban javít a régi garatkocsinál.',
    },
    ballast_hopper: {
      name: 'Zúzottkőszóró kocsi',
      era: 'Sárga ikergarat: menet közben szórja a friss követ a kopott pályára.',
    },
    crane_flat: {
      name: 'Darus pőrekocsi',
      era: 'A saját rakfelületéről emeli a helyére az új sínt és talpfát.',
    },
    ballast_regulator: {
      name: 'Ágyazatrendező gép',
      era: 'Ekék és kefe: visszarendezi az ágyazatot a helyére.',
    },
    catenary_car: {
      name: 'Felsővezeték-szerelő kocsi',
      era: 'Guruló műhely, a tetején szerelőállvánnyal. A vezeték alatt van otthon.',
    },
    tamper: {
      name: 'Aláverőgép',
      era: 'Megemeli a pályát, alátömi a követ, és megy tovább. Ennél gyorsabban semmi nem javít.',
    },
    narrow_tool_van: {
      name: 'Keskeny szerszámkocsi',
      era: 'Kis sárga kocsi, tele emelővel, kulccsal és sínszeggel. A brigád esőben is szárazon utazik benne.',
    },
    narrow_crane_flat: {
      name: 'Keskeny darus pőrekocsi',
      era: 'Kézi daru deszkapadlón, mellette sín és talpfa, használatra készen.',
    },
  },
  cargo: {
    goods: { name: 'Áru' },
    electronics: { name: 'Elektronika' },
    uranium: { name: 'Urán' },
    fuel_rod: { name: 'Fűtőrúd' },
    plastics: { name: 'Műanyag' },
    luxury: { name: 'Luxuscikk' },
    water: { name: 'Víz' },
    wheat: { name: 'Búza' },
    stone: { name: 'Kő' },
    wood: { name: 'Fa' },
    coal: { name: 'Szén' },
    oil: { name: 'Olaj' },
    iron: { name: 'Vas' },
    passengers: { name: 'Utasok' },
    food: { name: 'Élelem' },
    iron_ore: { name: 'Vasérc' },
    crude: { name: 'Nyersolaj' },
    diesel: { name: 'Gázolaj' },
    sand: { name: 'Homok' },
    copper_ore: { name: 'Rézérc' },
    wire: { name: 'Huzal' },
  },
  stations: {
    farm: {
      name: 'Tanyai megálló',
      flavor:
        'Búzát termel. Vidd a pályaudvarra, és a szélmalom élelmet őröl belőle a lakosoknak és a személyzetnek.',
    },
    lumber: { name: 'Fatelep', flavor: 'Fát vág építkezéshez és faszénhez.' },
    quarry: { name: 'Kőfejtő', flavor: 'Követ fejt építkezéshez és vashoz.' },
    uranium_mine: {
      name: 'Uránbánya',
      flavor: 'Uránt bányászik a köves talajból a fűtőelemgyárnak.',
    },
    pump: {
      name: 'Vízszivattyú',
      flavor:
        'Vizet szivattyúz a gőzmozdonyoknak és az üzemeknek. Teljesen feltölti a víztartályokat. Fűre vagy erdőbe kerül, közvetlenül a víz mellé.',
    },
    harbour: {
      name: 'Kikötő',
      flavor:
        'A hajói halat hoznak: élelmet a lakosoknak és a személyzetnek. A partra kerül, előtte sín, mögötte nyílt víz, ahová a stégje benyúlik.',
    },
    town: {
      name: 'Városháza',
      flavor:
        'A város központja. Lakóházakat és raktárt építve köré alapítod meg; az utasokhoz külön állomás kell.',
    },
    warehouse: {
      name: 'Raktár',
      flavor: 'Az áruját a város készletével osztja meg; városon kívül saját készlete van.',
    },
    depot: {
      name: 'Pályaudvar',
      flavor:
        'Kétvágányú pályaudvar négy kapuval. Az itt épült vonatok innen gördülnek ki, a kapunál kirakott áru pedig a készletbe kerül. Csak ezen át lehet bejutni.',
    },
    narrow_depot: {
      name: 'Keskeny pályaudvar',
      flavor:
        'Keskeny nyomtávú pályaudvar, egy átmenő vágánnyal. Keskeny vonatokat épít és tankol, amelyek 1×1-es íveken fordulnak: szűk helyekre, és a majdani bányákhoz.',
    },
    maglev_depot: {
      name: 'Mágnesvasúti kocsiszín',
      flavor:
        'Nyitott peron íves tető alatt, a rajta átfutó pályán. Itt épülnek a mágnesvasúti szerelvények, amelyek máson nem járnak; vezeték nem kell nekik, csak áram az erőművekből.',
    },
    space_elevator: {
      name: 'Űrlift',
      flavor:
        'Egyenesen felfelé futó vonal. Bármelyik vasút elmehet mellette. A vonatok hozzák, amiből lépcsőnként felépül, utána pedig amit az űr kér.',
    },
    tube_terminal: {
      name: 'Csőállomás',
      flavor:
        'Hosszú csarnok, amelyen átfut a cső. Itt lehet kapszulát venni és tartani, és innen rakodnak könnyű árut; az elektromos hálózatra kötve az egész egyenes csőszakaszt táplálja. Az utasok a cső melletti állomáson szállnak be; a feszültség alatti csövön legalább 40 csempére lévő két ilyen állomás távolsági utasokat kap, háromszor annyit.',
    },
    station: {
      name: 'Állomás',
      flavor:
        'Utasperonok a közeli lakóházaknak. Két állomást személykocsikkal összekötve embereket szállíthatsz a városok között.',
    },
    mine: { name: 'Vasbánya', flavor: 'Vasércet bányászik a köves talajból a vasműnek.' },
    sand_pit: {
      name: 'Homokbánya',
      flavor: 'Homokot termel a dűnékből és a partokról. A mozdonyok a sínre szórják a tapadásért.',
    },
    copper_mine: { name: 'Rézbánya', flavor: 'Rézércet bányászik a köves talajból a huzalműnek.' },
  },
  buildings: {
    workshop: {
      name: 'Műhely',
      flavor: 'Vasból és fából kovácsol árut, amit a városok megvesznek.',
    },
    electronics_works: {
      name: 'Elektronikai üzem',
      flavor: 'Huzalból és vasból elektronikát szerel össze.',
    },
    fuel_works: { name: 'Fűtőelemgyár', flavor: 'Fűtőrúddá préseli az uránt.' },
    reactor: {
      name: 'Reaktor',
      flavor: 'Fűtőrudat hasít, és öt erőműnyi áramot ad. Vizet kér hozzá, sokat.',
    },
    plastics_works: { name: 'Műanyaggyár', flavor: 'Széntűz fölött olajból műanyagot bont.' },
    luxury_works: {
      name: 'Luxuscikkgyár',
      flavor: 'Elektronikából és műanyagból a legdrágább holmikat készíti.',
    },
    windmill: {
      name: 'Szélmalom',
      flavor: 'Búzát őröl élelemmé. Egy búzából 5 élelem lesz, fejlesztésekkel 7, 9, 11, 13 és 15.',
    },
    kiln: {
      name: 'Faszénégető',
      flavor: 'Fából szenet éget a gőzmozdonyoknak és az erőműnek.',
    },
    grinder: { name: 'Kőőrlő', flavor: 'Követ zúz vassá sínhez, jelzőkhöz és gépekhez.' },
    refinery: {
      name: 'Olajfinomító',
      flavor: 'Szénből és vízből olajat készít a dízelmozdonyoknak.',
    },
    power_plant: {
      name: 'Erőmű',
      flavor: 'Üzemanyagot éget fával és vízzel, hogy áramot termeljen. Köss hozzá távvezetéket.',
    },
    substation: {
      name: 'Akkumulátor',
      flavor:
        'Oszlopokról veszi az áramot, hat csempén belül táplálja a vezetékeket és a házakat. Ha túl sok vonat fut alatta, mind együtt lassul.',
    },
    hydro_plant: {
      name: 'Vízerőmű',
      flavor:
        'Turbinák a folyóban. Nem kell üzemanyag, és kétszer annyit ad, mint egy széntüzelésű erőmű, de csak ott, ahol víz van.',
    },
    laboratory: {
      name: 'Laboratórium',
      flavor:
        'A közeli állomásra hozott árut kutatásra fordítja: új módokat talál arra, hogyan használd, amid már van.',
    },
    bridge_wood: {
      name: 'Fahíd',
      flavor:
        'Fa rácsos tartók alkotnak összefüggő hidat az egyenes sínek alatt. Építs hídpályát vízre vagy terepmélyedésen át, majd fektess rá egyenes sínt: a sín a magasabb part szintjét tartja. A teherbírás 80%-a fölött a vonatok fél sebességgel mennek át; a túl nehéz vonatok más útvonalat keresnek.',
    },
    bridge_stone: {
      name: 'Kőhíd',
      flavor:
        'Falazott ívek alkotnak összefüggő hidat az egyenes sínek alatt. Építs hídpályát vízre vagy terepmélyedésen át, majd fektess rá egyenes sínt: a sín a magasabb part szintjét tartja. A teherbírás 80%-a fölött a vonatok fél sebességgel mennek át; a túl nehéz vonatok más útvonalat keresnek.',
    },
    colliery: {
      name: 'Szénbánya',
      flavor: 'Domboldalba mélyített aknaszáj: három szén minden bányafáért. Csak dombra.',
    },
    ironworks: {
      name: 'Vasmű',
      flavor: 'Vasércet olvaszt szénnel vassá. Sokkal jobb a hozama, mint a kőőrlőé.',
    },
    oil_derrick: {
      name: 'Olajkút',
      flavor: 'Nyersolajat szivattyúz a földből. Csak olajszivárgásra.',
    },
    diesel_refinery: { name: 'Finomító', flavor: 'Nyersolajból gázolajat párol a mozdonyoknak.' },
    wire_mill: { name: 'Huzalmű', flavor: 'Rézércből huzalt húz, ebből készül a villamosítás.' },
  },
  decor: {
    signal: {
      name: 'Szemafor',
      flavor:
        'Fő- és előjelző kar egy oszlopon. Vízszintes karral tilt, felemelt karral szabad. Sínre kerül.',
    },
    water_tower: {
      name: 'Víztorony',
      flavor:
        'A város raktárából tölti vízzel a kifolyója alá álló gőzmozdonyokat. A közeli állomások is ebből kapnak. Szénrakodóval együtt teljes kiszolgálóhely.',
    },
    fuel_stop: {
      name: 'Szénrakodó',
      flavor:
        'A város raktárából tölti szénnel a csúszdája alá álló gőzmozdonyokat. A közeli állomások is ebből kapnak. Tegyél mellé víztornyot a teljes gőzös kiszolgáláshoz.',
    },
    fuel_pump: {
      name: 'Üzemanyagkút',
      flavor:
        'A város raktárából tölti a dízelmozdonyokat a sín fölé nyúló tömlőn át. A közeli állomások is ebből kapnak.',
    },
    power_line: {
      name: 'Távvezeték',
      flavor:
        'A sínek mentén viszi az áramot. Az oszlopokat egymás és az erőmű hatósugarán belül láncold.',
    },
    pylon: {
      name: 'Nagyfeszültségű oszlop',
      flavor:
        'Messzire viszi az áramot. Másik oszlophoz, erőműhöz és akkumulátorhoz ér el, a talajhoz nem: az áramot akkumulátor hozza le.',
    },
    townhouse: {
      name: 'Lakóház',
      flavor:
        '20 lakos otthona. Minden korszak egy újabb szintet nyit 60, 140, 300, 520 és 800 lakosnak; fejlesztés alatt senki sem költözik be. A lakóknak élelem és szén kell, magasabb szinten több is; amit elfogyasztanak, azt kifizetik, és amíg valami hiányzik, senki sem költözik be.',
    },
  },
  contractTemplates: {
    local: { name: 'Helyi fuvar' },
    bulk: { name: 'Tömeges rendelés' },
    rush: { name: 'Sürgős rendelés' },
    charter: { name: 'Nagy megbízás' },
    standing: { name: 'Állandó ellátás' },
  },
  contractRarities: {
    common: { name: 'Gyakori' },
    uncommon: { name: 'Nem gyakori' },
    rare: { name: 'Ritka' },
    epic: { name: 'Epikus' },
    legendary: { name: 'Legendás' },
  },
  trackPieces: {
    straight: { name: 'Egyenes' },
    curve: { name: 'Ív' },
    switch: { name: 'Váltó' },
    switch3: { name: 'Háromutas váltó' },
    crossing: { name: 'Keresztezés' },
    bridge: { name: 'Híd' },
  },
  biomes: {
    plains: { name: 'Síkság', desc: 'Nyílt füves vidék. A tanyák jól teremnek.' },
    forest: {
      name: 'Erdő',
      desc: 'Sűrű erdő. A fatelepek többet vágnak; a sínnél irtás is kell, ez többe kerül.',
    },
    desert: {
      name: 'Sivatag',
      desc: 'Forró és száraz. A kőfejtők többet fejtenek, a szivattyúk kevés vizet találnak, a gőzmozdonyok többet isznak.',
    },
    taiga: {
      name: 'Tajga',
      desc: 'Hideg fenyveserdő. A fatelepek és a szivattyúk jól, a tanyák gyengén teljesítenek; a vonatok kicsit lassabbak.',
    },
    swamp: {
      name: 'Mocsár',
      desc: 'Vizes alföld. A szivattyúk bőven adnak; a sínhez töltés kell, a vonatok vánszorognak.',
    },
    ocean: { name: 'Óceán', desc: 'Nyílt víz itt-ott egy szigettel. A parton jók a szivattyúk.' },
    lake: { name: 'Tó', desc: 'Medencét kitöltő állóvíz. Jól merítenek a szivattyúk; csak híd.' },
    river: {
      name: 'Folyó',
      desc: 'A hegyektől tóig vagy tengerig futó víz. Jól merítenek a szivattyúk; híd vezet át rajta.',
    },
    beach: {
      name: 'Tengerpart',
      desc: 'Homok a tenger partján. A kőfejtők keveset találnak; a szivattyúk sós vizet kapnak.',
    },
    mountain: {
      name: 'Hegység',
      desc: 'Csupasz szikla, odafent hó és gleccserjég. A kőfejtők többet fejtenek; a sín drágább, a vonatok lassabban kapaszkodnak; a szivattyúk keveset találnak.',
    },
  },
} as const satisfies Record<string, Record<string, Partial<Record<string, string>>>>;

/** The Game tuning screen's rows, by rule key; a rule with no hint has none here either. */
export const HU_RULES: Record<string, { label: string; hint?: string }> = {
  startMoney: { label: 'Kezdő pénz' },
  buildCostMul: { label: 'Építési költség x', hint: '0 = ingyenes építés' },
  upgradeTimeMul: {
    label: 'Fejlesztési idő x',
    hint: 'ennyi játékidőre zár be egy épület a fejlesztéshez; 0 = minden fejlesztés azonnali',
  },
  refundRate: { label: 'Visszatérítés aránya' },
  runningCostMul: { label: 'Üzemanyag-fogyasztás x' },
  wheatPerCrew: { label: 'Élelem fejenként hetente' },
  needsMul: {
    label: 'Lakóházak szükségletei x',
    hint: 'amit a lakosok az élelmen felül fogyasztanak; 0 kikapcsolja',
  },
  townStoreCap: { label: 'Városi készlet (városháza)' },
  buildReach: { label: 'Építés ennyi csempén belüli készletből', hint: 'csempe egy készlettől' },
  depotWorksReach: {
    label: 'Depó melletti műhely a közös készletből, ennyi csempén belül',
    hint: 'normál módban, csempe a depótól; 0 = kikapcsolva',
  },
  siteRate: { label: 'Építkezés napi anyagfelvétele', hint: 'egység anyag, nehéz módban' },
  fuelReach: {
    label: 'Pálya menti tankolás ennyi csempén belüli készletből',
    hint: 'csempe egy készlettől, városon kívül',
  },
  warehouseCap: { label: 'Raktárkészlet szintenként' },
  depotCap: { label: 'Pályaudvar készletének felső határa' },
  easyStockCap: { label: 'Közös készlet felső határa (könnyű mód)' },
  repeatCostStep: { label: 'Többletköltség ismételt építésenként' },
  inCabCost: { label: 'Vezetőállás-jelzés beszerelése' },
  trackCostScale: { label: 'Sínköltség szorzója' },
  startingResourceScale: { label: 'Kezdő nyersanyagok szorzója' },
  startSuppliesMul: { label: 'Kezdő szén és víz x' },
  ageGoalMul: {
    label: 'Korszakcélok x',
    hint: 'amit minden korszak kér a belépéshez, ennyiszer; 1 = a felsorolt célok',
  },
  researchCostMul: {
    label: 'Kutatás árui x',
    hint: 'amennyi árut egy kutatás kér, ennyiszer; a már folyó kutatás ára nem változik',
  },
  chunkCost: { label: 'Chunk ára (első gyűrű)' },
  chunkCostMul: { label: 'Chunk árának emelkedése gyűrűnként (×első)' },
  powerCap: { label: 'Áramakkumulátor' },
  groundCost: { label: 'Föld emelése vagy süllyesztése, csempénként és szintenként' },
  drillCost: { label: 'Fúró, kifúrt csempénként' },
  portalCost: { label: 'Alagútszáj' },
  drillStone: { label: 'Kő kifúrt csempénként' },
  startStock: { label: 'Kezdő áruk x' },
  spotPriceMul: { label: 'Azonnali ár x' },
  shortPriceRise: { label: 'Áremelkedés hiányból vett egységenként' },
  shortPriceMax: { label: 'Hiányból vett legmagasabb ár x' },
  shortPriceSlide: { label: 'Az ár visszacsúszása (hét)' },
  lowMoneyWarn: { label: 'Alacsony pénz figyelmeztetése ez alatt' },
  payoutMul: { label: 'Szerződés kifizetése x' },
  failPenaltyMul: {
    label: 'Mulasztási bírság x',
    hint: 'az elmulasztott határidő bírságát szorozza, ami a kifizetés egy hányada; a felmondás a bírság felébe kerül; 0 = nincs bírság, nincs felmondási díj',
  },
  contractSpeedBonus: {
    label: 'Gyors teljesítés jutalma',
    hint: 'a kifizetés ennyivel nő, ha a szerződés a lenti határidő-részen belül teljesül; 0 = nincs',
  },
  contractSpeedWithin: {
    label: 'Gyors teljesítés határa (a határidő hányada)',
    hint: 'az elfogadástól számítva; 0,5 = a határidő első fele',
  },
  contractStreakStep: {
    label: 'Sorozatjutalom szerződésenként',
    hint: 'minden egymás után teljesített szerződés ennyivel növeli a következők kifizetését; egy elmulasztott vagy lemondott szerződés megszakítja a sorozatot',
  },
  contractStreakMax: {
    label: 'Sorozatjutalom legfeljebb',
    hint: 'a sorozat legfeljebb ennyivel növeli a kifizetést, a kifizetés hányadában',
  },
  deadlineMul: { label: 'Határidő hossza x' },
  contractOfferCount: {
    label: 'Nyitott ajánlatok a kezdő chunkon',
    hint: 'egyben az ott tartható aktív szerződések száma; a vásárolt föld növeli; soha nem több a „Legtöbb nyitott ajánlat” értéknél, ezt a kezdőértéket is beleértve',
  },
  contractOffersPerChunk: {
    label: 'Nyitott ajánlat vásárolt chunkonként',
    hint: 'hozzáadódik az ajánlatokhoz és az aktív szerződésekhez, lefelé kerekítve; 0 = a föld nem ad többet',
  },
  contractOfferMax: {
    label: 'Legtöbb nyitott ajánlat',
    hint: 'az ajánlatok és az aktív szerződések felső határa, akármennyi a földed',
  },
  contractRefreshDays: { label: 'Ajánlatok frissítése (nap)' },
  trainSpeedMul: { label: 'Vonatsebesség x' },
  lineSpeedBranch: { label: 'Mellékvonal sebessége' },
  lineSpeedNarrow: { label: 'Keskeny vonal sebessége' },
  smallOnBigLine: {
    label: 'Kis vonat nagy vonalon',
    hint: 'többlet útvonalköltség vonalméretenként a vonat osztálya fölött; 0,25 = +25%',
  },
  narrowUnlocked: { label: 'Keskeny nyomtáv elérhető (0 vagy 1)' },
  lineAgeLocks: {
    label: 'Vonalak korszakonként nyílnak (0 vagy 1)',
    hint: 'Fővonal a Dízelkorszaktól, Törzsvonal a Villamos korszaktól; 0 minden vonalat azonnal megnyit',
  },
  loadRateMul: { label: 'Rakodási sebesség x' },
  productionMul: { label: 'Termelés x' },
  capacityMul: { label: 'Raktárkapacitás x' },
  daySeconds: { label: 'Nap hossza (valós mp, 1x sebességen)' },
  seasonDays: { label: 'Évszak hossza (nap)' },
  rainChanceMul: { label: 'Eső esélye x' },
  firstTrainWaitSeconds: {
    label: 'Új vonat várakozása (játékmásodperc)',
    hint: 'meddig vár egy automatikus útvonalra küldött vonat a teli kocsikra egy megállóban, mielőtt a meglévő rakománnyal indul (az első körben legfeljebb 45); 240 egy egész nap',
  },
  eventsAfterFirstContract: {
    label: 'Nincs esemény az első szerződésig (0 vagy 1)',
    hint: 'az események az első teljesített szerződésig várnak, hogy az első napokat ne szakítsák meg',
  },
  eventsHoldMaxDays: {
    label: 'Az eseménytartás leghosszabb ideje (nap)',
    hint: 'a fenti tartás ezen a napon véget ér, akkor is, ha nem teljesült szerződés',
  },
  eventsOn: {
    label: 'Események (0 vagy 1)',
    hint: 'apró események választással; a 0 kikapcsolja őket',
  },
  eventRateMul: {
    label: 'Események gyakorisága x',
    hint: '1-nél nagyjából 2,5 naponta egy esemény; a 0 leállítja őket',
  },
  eventLossMul: {
    label: 'Eseményveszteségek x',
    hint: 'mennyire lassítja a vonalat és a várost egy hófúvás, árvíz vagy sztrájk; 0 = csak időbe kerül',
  },
  eventFailFine: {
    label: 'Bírság a félresikerült helyzetért',
    hint: 'ennyi pénzt visz el, ha magára hagyod, és lejár; 0 = semmit',
  },
  fogChanceMul: { label: 'Köd esélye x' },
  mapSize: { label: 'Térkép mérete (csempe)' },
  waterLevel: { label: 'Vízszint' },
  hillLevel: { label: 'Dombszint' },
  rockLevel: { label: 'Sziklaszint' },
  forestDensity: { label: 'Erdőküszöb', hint: 'alacsonyabb = több erdő' },
  trackWearMul: {
    label: 'Sínkopás x',
    hint: 'a vonatok és az idő okozta kopás szorzója; 0 = nincs kopás',
  },
  trackHpNarrow: { label: 'Keskeny vonal elemének élete' },
  trackHpBranch: { label: 'Mellékvonal elemének élete' },
  trackHpMain: { label: 'Fővonal elemének élete' },
  trackHpTrunk: { label: 'Törzsvonal elemének élete' },
  trackWearNarrow: { label: 'Keskeny vonal kopása x' },
  trackWearBranch: { label: 'Mellékvonal kopása x' },
  trackWearMain: { label: 'Fővonal kopása x' },
  trackWearTrunk: { label: 'Törzsvonal kopása x' },
  trackWearPerTonne: {
    label: 'Kopás a vonat tonnánként',
    hint: 'ennyi életet visz el egy vonat a tömege minden tonnája után, a vonal szorzója előtt',
  },
  trackTimeWear: {
    label: 'Kopás naponta (az elem életének része)',
    hint: 'minden elem naponta ennyit veszít, vonattal vagy anélkül',
  },
  trackDegradedAt: { label: 'Leromlott ez alatt (az élet része)' },
  trackCloseAt: {
    label: 'Leromlás közelében ez alatt (az élet része)',
    hint: 'a karbantartó vonatok innentől gondoznak egy elemet',
  },
  trackDegradedSpeed: { label: 'Leromlott sín sebessége x' },
  trackDegradedWear: { label: 'Leromlott sín kopása x' },
  trackCrawlSpeed: {
    label: 'Kúszás sebessége használhatatlan sínen',
    hint: 'csempe másodpercenként',
  },
  trackRepairPrice: {
    label: 'Vonatos javítás ára (az építési költség része)',
    hint: 'az elem teljes életének javításáért',
  },
  trackRepairSeconds: {
    label: 'Vonatos javítás ideje (játékmásodperc)',
    hint: 'az elem teljes életének javításáért',
  },
  trackLookSeconds: {
    label: 'Karbantartó vonat munkakeresése (játékmásodperc)',
    hint: 'milyen gyakran néz újra körül a munka nélküli vonat',
  },
  trackYieldSeconds: {
    label: 'Karbantartó vonat kitérése ennyi után (játékmásodperc)',
    hint: 'meddig tarthat fel egy vonatot, a használhatatlan elemet kivéve',
  },
  trackHandRepairMul: {
    label: 'Kézi javítás ára x',
    hint: 'a vonatos javítás árának többszöröse',
  },
  landmarkChance: {
    label: 'Ritka nevezetességek esélye x',
    hint: '0 = nincs ritka nevezetesség az újonnan generált földön',
  },
};
/** The tuning groups, by the English name `RULE_META` keeps them under. */
export const HU_RULE_GROUPS: Record<string, string> = {
  Start: 'Kezdés',
  Economy: 'Gazdaság',
  Contracts: 'Szerződések',
  'Trains & stations': 'Vonatok és állomások',
  'Time & weather': 'Idő és időjárás',
  Map: 'Térkép',
  'Track wear': 'Sínkopás',
};

/** What each save upgrade filled in, by the format version it upgrades from (`MIGRATIONS`). */
export const HU_MIGRATIONS: Record<number, string> = {
  1: 'a szolgáltatások és jelzők listája üresen indult',
  2: 'a világ leírása a magból, alapértelmezett térképparaméterekkel újjáépítve',
  3: 'az üzemek listája üresen indult',
  4: 'a saját chunkok az elért szintből újjáépítve: a kezdő chunktól annyi gyűrűn belül minden chunk',
  5: 'az 1. nap évszaka tavasz',
  6: 'a városok üresen indultak, az állomások 0 forgatással, az útvonalmódok az új nevekre átírva, a kezdőhelyre pályaudvar került (betöltéskor érvényesül)',
  7: 'a kereskedelmi pult üresen nyílt: nincs állandó ügylet, az üzemanyag alapáron; az útvonalmódok az új nevekre átírva',
  8: 'minden sínelem széles sínnek számít; a feszültség alatti sínekre felsővezeték került (betöltéskor érvényesül); a régi lakóházak 1. szintű, hatlakosú lakóházak lettek; a hírnév megszűnt: az elért szint lett a korszak (legfeljebb a Villamos korszak), az összes bevétel 0-ról indul, a termelési lánc egyszerű; a szerződések gyakoriak, vonat nélkül; az automatikus elfogadás ritkaságonkénti beállítás lett',
  9: 'a járműparkban lévő minden modell receptje megadva; a mozdonymódok az alapszabály szerint (az első egység vezet, a vezérlési osztályába tartozók többes vezérlésben, a többiek kettős vontatásban; betöltéskor érvényesül); az akkumulátorkocsik üresen indulnak',
  10: 'a szerződésajánlatok lassabban jönnek (egyszerre kettő, hatnaponta), hacsak kézzel nincs hangolva; a nagysebességű küldetés befejezetlenül indul',
  11: 'heti élelmezés, üzemfejlesztések, önálló hídpályák és utasállomások; a meglévő városházák megtartják a városukat',
  12: "a széles nyomtávú ívek és váltók egycsempések voltak: keskeny nyomtávúak lettek, és a hozzájuk futó vonalakat 2×2-es elemekkel újra kell fektetni. A Stephenson's Rocket és az Mk48 mostantól keskeny nyomtávú: hívd vissza a vonataikat, és állítsd össze újra a járműparkba került keskeny kocsikkal",
  13: 'a vonatok útvonal nélkül állnak és keresnek egyet, ahogy eddig minden betöltés után: nincs félreállási útvonaluk, újra kérhetők, hogy hátráljanak, nincs kizárt megálló és kiszolgálóhely, és azonnal üzemanyagot vagy vizet keresnek; mostantól a mentés megőrzi, mit csinált a vonat',
  14: 'semmi sem állt fejlesztés alatt: a fejlesztés mostantól játékidőbe telik, addig zárva tartja az épületet, és a mentés megőrzi a folyamatban lévőket',
  15: 'minden üzem úgy néz, ahogy rajzolták (0 forgatás); mostantól az állomások, üzemek és házak négy irány egyikében állnak, és a mentés megőrzi ezt',
  16: 'egyik vonat sem félreállás közben mentődött: a félreálló vonat a beállás helyén vár, a mozgó újratervez, a várakozó újra néz, az útban álló tétlen vonat és a beszorulás azonnal újra próbálkozik, a megjegyzések üresek; mostantól a mentés mindezt megőrzi, és minden vonat ott folytatja, ahol tartott',
  17: 'a Termelés és a Gyűjtés egy Teherfuvar móddá vált: az ilyen vonatok mostantól Teherfuvarként oda mennek, ahol a legtöbb áru áll, termelőhöz vagy raktárhoz, a termelők áruját raktárba vagy pályaudvarra, a raktárakét pályaudvarra viszik; mostantól a mentés megőrzi, hol rakott le árut a vonat',
  18: 'a még nem tárolt talajú generált térkép talaja a szokásos módon készül el, chunkonként tárolódik, és a mentés azonnal íródik (betöltéskor érvényesül); mostantól a mentés minden chunk talaját megőrzi, így a térképgenerálás változása csak az új földekre hat',
  19: 'nem épült út: az útlista üresen indult',
  20: 'a közös készlet a kezdő pályaudvarra került; minden raktár megtartja a saját áruját',
  21: 'a hat vonaltípus váltotta fel a sínosztályokat: a széles és a nagysebességű sín Mellékvonal lett, az átmenetek Mellékvonal-egyenesek',
  22: 'a vonatok színkódot kaptak: a régebbi mentések minden vonata az első színt kapja',
  28: 'a fa többé nem mozdonyüzemanyag: a fával fűtött gőzmozdonyok ezentúl szénnel mennek, a tartályukban ugyanannyi energiával',
  29: 'a sínek élettel indulnak: minden elem teljes épségű, a kopásról szóló figyelmeztetések még nem jelentek meg',
  31: 'a játék nehézséget kapott: minden régebbi játék Normál, és megtartja a termelési láncát',
  33: 'a szerződések határidejét elmulasztani sokkal többe kerül, mint eddig (Normálon a kifizetés 15%-a, Nehézen 30%-a, Könnyűn semmi), a lemondás ennek a fele, és ez a már elvállalt szerződésekre is áll; az egymás után időben teljesített szerződések növekvő bónuszt adnak, ez a sorozat 0-ról indul',
  36: 'a lakóházaknak szükségleteik lettek: az 1. szinttől szénnel fűtenek, a magasabb szintek többet kérnek, és a lakosok fizetnek azért, amit elfogyasztanak; minden ház teljesített szükségletekkel indul',
  37: 'megérkezett a kutatás: építs Laboratóriumot egy állomás mellé, és válaszd ki, min dolgozzon',
};
