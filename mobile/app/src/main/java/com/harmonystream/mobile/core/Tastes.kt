package com.harmonystream.mobile.core

/** Everything on the Interests page, and what goes with what. Ids are saved in people's accounts: never change or reuse one. */
object Tastes {
    enum class Group(val title: String, val shown: Int) {
        LANGUAGES("Languages and regions", 12), GENRES("Genres", 14), MOODS("Moods", 9), ACTIVITIES("Activities", 8), ERAS("Eras", 8), ARTISTS("Artists", 16),
    }

    /** [mark] is a letter from the language's own script. [query] is what fills this interest's row on Home. */
    data class Taste(val id: String, val name: String, val group: Group, val query: String, val related: List<String> = emptyList(), val mark: String = "")

    private const val CUSTOM = "custom:"
    const val MAX = 60

    private fun g(group: Group, vararg rows: String) = rows.map { row ->
        val (id, name, query, related) = row.split('|').map { it.trim() }.let { it + List(4 - minOf(4, it.size)) { "" } }
        val label = name.substringBefore('~')
        Taste(id, label, group, query.ifEmpty { if (group == Group.ARTISTS) "$label official video" else "best $label songs official audio" }, related.split(' ').filter { it.isNotEmpty() }, name.substringAfter('~', ""))
    }

    val ALL: List<Taste> = g(
        Group.LANGUAGES,
        "hindi|Hindi~ह|hindi song official video|bollywood indian-indie arijit-singh shreya-ghoshal romantic 90s-bollywood desi-hip-hop pritam atif-aslam retro-bollywood",
        "punjabi|Punjabi~ਪ||punjabi-hip-hop bhangra karan-aujla diljit-dosanjh ap-dhillon sidhu-moose-wala haryanvi shubh punjabi-folk jasmine-sandlas party",
        "english|English~A|english pop song official video|pop taylor-swift the-weeknd ed-sheeran rock hip-hop rnb billie-eilish coldplay 2010s",
        "tamil|Tamil~த||anirudh ar-rahman kollywood sid-sriram telugu malayalam yuvan ilaiyaraaja",
        "telugu|Telugu~త|telugu full video song|dsp thaman tollywood sid-sriram tamil anirudh kannada",
        "malayalam|Malayalam~മ|malayalam song official video|tamil sushin-shyam indian-indie kannada vineeth-sreenivasan",
        "kannada|Kannada~ಕ|kannada song official video|telugu tamil malayalam sanjith-hegde",
        "bengali|Bengali~ব|bengali song official video|arijit-singh anupam-roy indian-folk rabindra-sangeet shreya-ghoshal",
        "marathi|Marathi~म|marathi song official video|ajay-atul indian-folk hindi devotional",
        "gujarati|Gujarati~ગ|gujarati song official video|garba indian-folk kinjal-dave devotional",
        "haryanvi|Haryanvi~ह||masoom-sharma punjabi bhojpuri renuka-panwar desi-hip-hop workout",
        "bhojpuri|Bhojpuri~भ||pawan-singh khesari haryanvi party indian-folk",
        "urdu|Urdu~ا|pakistani song official video|ghazal qawwali atif-aslam rahat-fateh-ali-khan nusrat sufi coke-studio",
        "assamese|Assamese~অ|assamese song official video|zubeen-garg bengali indian-folk",
        "odia|Odia~ଓ|odia song official video|bengali indian-folk devotional",
        "nepali|Nepali~न|nepali song official video|sajjan-raj-vaidya indian-indie acoustic",
        "k-pop|K-pop~한||bts blackpink newjeans stray-kids j-pop pop party",
        "spanish|Spanish~Ñ|cancion oficial video|latin reggaeton bad-bunny shakira karol-g",
        "japanese|Japanese~あ|j-pop official music video|j-pop anime yoasobi lofi k-pop",
        "arabic|Arabic~ع|arabic song official video|amr-diab turkish afrobeats",
        "french|French~É|chanson francaise clip officiel|stromae pop jazz",
        "portuguese|Portuguese~Ã|musica brasileira clipe oficial|latin funk spanish",
        "turkish|Turkish~Ş|turkish song official video|arabic pop",
    ) + g(
        Group.GENRES,
        "bollywood|Bollywood|new bollywood song official video|arijit-singh pritam 90s-bollywood shreya-ghoshal romantic hindi retro-bollywood bollywood-dance atif-aslam",
        "pop|Pop||taylor-swift dua-lipa ed-sheeran english the-weeknd dance-pop k-pop billie-eilish 2010s",
        "hip-hop|Hip-hop||drake eminem kendrick-lamar travis-scott desi-hip-hop trap rnb workout old-school-hip-hop",
        "indian-indie|Indian indie||anuv-jain prateek-kuhad local-train acoustic indie chill darshan-raval",
        "desi-hip-hop|Desi hip-hop||seedhe-maut divine raftaar badshah krsna punjabi-hip-hop emiway hip-hop honey-singh",
        "rock|Rock||coldplay imagine-dragons linkin-park queen metal alternative 90s classic-rock arctic-monkeys",
        "indie|Indie||arctic-monkeys tame-impala indian-indie alternative acoustic chill lana-del-rey",
        "edm|EDM|edm official music video|alan-walker avicii martin-garrix house party techno gaming",
        "lofi|Lo-fi||study chill sleep rain focus jazz acoustic",
        "rnb|R&B|r&b song official video|the-weeknd frank-ocean sza soul hip-hop late-night romantic",
        "classical|Classical||hans-zimmer hindustani carnatic focus piano sleep",
        "devotional|Devotional|bhajan official video|jubin-nautiyal hansraj-raghuwanshi meditation morning indian-folk",
        "ghazal|Ghazal||jagjit-singh ghulam-ali urdu qawwali sad retro-bollywood",
        "sufi|Sufi|sufi song official video|nusrat rahat-fateh-ali-khan qawwali urdu coke-studio kailash-kher",
        "bhangra|Bhangra|bhangra song official video|punjabi diljit-dosanjh party wedding dance punjabi-folk",
        "punjabi-hip-hop|Punjabi hip-hop|punjabi rap song official video|karan-aujla sidhu-moose-wala shubh ap-dhillon punjabi desi-hip-hop workout",
        "punjabi-folk|Punjabi folk|gurdas maan surinder kaur punjabi folk song|punjabi bhangra satinder-sartaaj sufi",
        "qawwali|Qawwali|qawwali song official video|nusrat sufi rahat-fateh-ali-khan urdu ghazal",
        "bollywood-dance|Bollywood dance|bollywood dance song full video|party badshah bollywood wedding dance neha-kakkar",
        "indian-folk|Indian folk|indian folk song official video|punjabi-folk devotional coke-studio kailash-kher",
        "hindustani|Hindustani classical|raag bandish vocal song|ravi-shankar carnatic classical meditation ghazal",
        "carnatic|Carnatic|carnatic song official audio|tamil hindustani classical devotional",
        "kollywood|Tamil film songs|tamil full video song|tamil anirudh ar-rahman yuvan",
        "tollywood|Telugu film songs|telugu lyrical video song|telugu dsp thaman",
        "rabindra-sangeet|Rabindra Sangeet|rabindra sangeet song|bengali classical anupam-roy",
        "garba|Garba|garba song official video|gujarati dance party kinjal-dave",
        "coke-studio|Coke Studio|coke studio official video|sufi urdu indian-folk indian-indie",
        "trap|Trap|trap rap song official video|travis-scott hip-hop drake workout",
        "old-school-hip-hop|Old-school hip-hop|90s hip hop official video|eminem hip-hop 90s kendrick-lamar",
        "dance-pop|Dance pop|dance pop official video|dua-lipa pop party edm",
        "alternative|Alternative|alternative rock official video|radiohead rock indie arctic-monkeys",
        "classic-rock|Classic rock|classic rock official video|queen rock 70s 80s the-beatles",
        "metal|Metal||metallica rock linkin-park workout",
        "house|House||edm techno party late-night",
        "techno|Techno|techno track official audio|house edm party",
        "soul|Soul|soul song official video|rnb jazz 70s",
        "jazz|Jazz|jazz standard song official audio|soul lofi piano classical coffee",
        "country|Country||acoustic road-trip rock",
        "latin|Latin||reggaeton bad-bunny spanish shakira dance",
        "reggaeton|Reggaeton|reggaeton video oficial|bad-bunny latin karol-g party",
        "afrobeats|Afrobeats||burna-boy dance amapiano party",
        "amapiano|Amapiano|amapiano official video|afrobeats house dance",
        "j-pop|J-pop|j-pop official music video|yoasobi anime japanese k-pop",
        "anime|Anime|anime opening official video|j-pop yoasobi gaming japanese",
        "reggae|Reggae|reggae song official video|bob-marley chill road-trip",
        "funk|Funk|funk song official video|soul bruno-mars 70s dance",
        "piano|Piano|piano piece official audio|classical focus sleep hans-zimmer",
        "soundtracks|Film scores|movie theme score official audio|hans-zimmer classical focus",
    ) + g(
        Group.MOODS,
        "romantic|Romantic|romantic song official video|arijit-singh ed-sheeran wedding rnb acoustic atif-aslam late-night",
        "sad|Sad songs|sad song official video|arijit-singh ghazal billie-eilish late-night b-praak acoustic",
        "happy|Happy|happy song official video|dance pop party morning feel-good",
        "chill|Chill|chill song official audio|lofi acoustic indie coffee rain late-night",
        "energetic|Energetic|energetic song official video|workout edm party hip-hop",
        "calm|Calm|calm acoustic song official audio|sleep meditation piano acoustic",
        "late-night|Late night|late night drive song official audio|the-weeknd rnb lofi chill sad",
        "motivational|Motivational|motivational song official video|workout running eminem energetic",
        "nostalgic|Nostalgic|2000s nostalgia song official video|90s-bollywood 90s 2000s retro-bollywood",
        "feel-good|Feel-good|feel good song official video|happy road-trip pop bruno-mars",
        "heartbreak|Heartbreak|heartbreak song official video|sad b-praak late-night adele",
        "rain|Rainy day|barish song official video|chill lofi romantic coffee",
    ) + g(
        Group.ACTIVITIES,
        "workout|Workout|gym song official music video|energetic punjabi-hip-hop running edm motivational hip-hop",
        "party|Party|party dance songs official audio|bollywood-dance badshah dance honey-singh edm dance-pop wedding",
        "study|Study|lofi beat official visualizer|lofi focus piano classical",
        "road-trip|Road trip|travel song official video|feel-good coldplay local-train rock acoustic",
        "sleep|Sleep|piano lullaby official audio|calm piano rain meditation lofi",
        "dance|Dance|dance song official video|party bollywood-dance bhangra dance-pop reggaeton",
        "wedding|Wedding|wedding song bollywood official video|bhangra romantic bollywood-dance punjabi",
        "acoustic|Acoustic sessions|acoustic version official video|prateek-kuhad ed-sheeran indian-indie chill calm",
        "focus|Focus|ludovico einaudi official audio|study lofi piano classical",
        "running|Running|running motivation song official audio|workout edm energetic",
        "meditation|Meditation|deva premal krishna das mantra|calm devotional hindustani sleep",
        "gaming|Gaming|ncs release official video|edm alan-walker trap anime",
        "cooking|Cooking|kitchen feel good song official audio|jazz feel-good retro-bollywood",
        "morning|Morning|good morning song official audio|happy devotional acoustic coffee",
        "coffee|Coffee break|norah jones jack johnson official video|jazz acoustic chill indie",
    ) + g(
        Group.ERAS,
        "retro-bollywood|Golden era Bollywood|kishore kumar lata mangeshkar full video song|kishore-kumar lata-mangeshkar mohammed-rafi mukesh rd-burman ghazal",
        "90s-bollywood|90s Bollywood|udit narayan alka yagnik full video song|udit-narayan kumar-sanu alka-yagnik sonu-nigam 2000s-bollywood romantic retro-bollywood",
        "2000s-bollywood|2000s Bollywood|emraan hashmi full video song|kk shaan sonu-nigam pritam himesh 90s-bollywood",
        "70s|70s|70s hit song official video|classic-rock the-beatles queen soul 80s",
        "80s|80s|80s pop official video remastered|michael-jackson queen 70s 90s classic-rock",
        "90s|90s|backstreet boys britney spears official video|old-school-hip-hop rock 80s 2000s",
        "2000s|2000s|2000s hit song official video|eminem linkin-park coldplay 2010s 90s",
        "2010s|2010s|maroon 5 katy perry onerepublic official video|ed-sheeran bruno-mars one-direction taylor-swift 2000s",
        "new|New releases|new song official video this week|pop bollywood punjabi",
    ) + g(
        Group.ARTISTS,
        "arijit-singh|Arijit Singh||shreya-ghoshal pritam atif-aslam jubin-nautiyal romantic bollywood darshan-raval armaan-malik",
        "karan-aujla|Karan Aujla||ap-dhillon shubh sidhu-moose-wala diljit-dosanjh punjabi-hip-hop punjabi",
        "taylor-swift|Taylor Swift||ed-sheeran billie-eilish olivia-rodrigo adele pop ariana-grande lana-del-rey",
        "shreya-ghoshal|Shreya Ghoshal||arijit-singh sunidhi-chauhan sonu-nigam bollywood alka-yagnik neha-kakkar",
        "the-weeknd|The Weeknd||drake post-malone frank-ocean rnb late-night travis-scott dua-lipa",
        "ap-dhillon|AP Dhillon||karan-aujla shubh diljit-dosanjh sidhu-moose-wala punjabi-hip-hop punjabi",
        "diljit-dosanjh|Diljit Dosanjh||karan-aujla ap-dhillon bhangra punjabi satinder-sartaaj jasmine-sandlas",
        "ar-rahman|A. R. Rahman||sid-sriram tamil hariharan pritam kollywood 90s-bollywood",
        "anuv-jain|Anuv Jain||prateek-kuhad darshan-raval local-train indian-indie acoustic",
        "sidhu-moose-wala|Sidhu Moose Wala||karan-aujla shubh ap-dhillon punjabi-hip-hop punjabi",
        "ed-sheeran|Ed Sheeran||taylor-swift shawn-mendes coldplay pop acoustic bruno-mars",
        "pritam|Pritam||arijit-singh vishal-shekhar amit-trivedi bollywood kk",
        "bts|BTS||blackpink stray-kids newjeans k-pop",
        "atif-aslam|Atif Aslam||arijit-singh rahat-fateh-ali-khan urdu romantic kk",
        "drake|Drake||the-weeknd travis-scott kendrick-lamar post-malone hip-hop",
        "kishore-kumar|Kishore Kumar||lata-mangeshkar mohammed-rafi rd-burman mukesh retro-bollywood",
        "badshah|Badshah||honey-singh raftaar neha-kakkar desi-hip-hop party",
        "honey-singh|Honey Singh|yo yo honey singh official video|badshah raftaar party desi-hip-hop",
        "jubin-nautiyal|Jubin Nautiyal||arijit-singh darshan-raval armaan-malik romantic devotional",
        "neha-kakkar|Neha Kakkar||badshah tony-kakkar sunidhi-chauhan bollywood-dance party",
        "darshan-raval|Darshan Raval||armaan-malik jubin-nautiyal anuv-jain romantic",
        "armaan-malik|Armaan Malik||arijit-singh darshan-raval jubin-nautiyal romantic",
        "sonu-nigam|Sonu Nigam||udit-narayan kk shaan 90s-bollywood kumar-sanu",
        "lata-mangeshkar|Lata Mangeshkar||asha-bhosle kishore-kumar mohammed-rafi retro-bollywood",
        "mohammed-rafi|Mohammed Rafi||kishore-kumar mukesh lata-mangeshkar retro-bollywood",
        "mukesh|Mukesh|mukesh old hindi song|kishore-kumar mohammed-rafi retro-bollywood",
        "asha-bhosle|Asha Bhosle||lata-mangeshkar rd-burman kishore-kumar retro-bollywood",
        "rd-burman|R. D. Burman|r d burman song|kishore-kumar asha-bhosle retro-bollywood",
        "udit-narayan|Udit Narayan|udit narayan full video song|kumar-sanu alka-yagnik sonu-nigam 90s-bollywood",
        "kumar-sanu|Kumar Sanu|kumar sanu full video song|udit-narayan alka-yagnik 90s-bollywood",
        "alka-yagnik|Alka Yagnik|alka yagnik full video song|udit-narayan kumar-sanu 90s-bollywood",
        "kk|KK|kk bollywood singer full video song|shaan atif-aslam pritam 2000s-bollywood",
        "shaan|Shaan|shaan bollywood singer full video song|kk sonu-nigam 2000s-bollywood",
        "himesh|Himesh Reshammiya||pritam 2000s-bollywood kk",
        "sunidhi-chauhan|Sunidhi Chauhan||shreya-ghoshal neha-kakkar bollywood-dance",
        "vishal-shekhar|Vishal-Shekhar|vishal shekhar full video song|pritam amit-trivedi bollywood",
        "amit-trivedi|Amit Trivedi||pritam vishal-shekhar indian-indie",
        "b-praak|B Praak||arijit-singh sad heartbreak punjabi",
        "tony-kakkar|Tony Kakkar||neha-kakkar badshah party",
        "shubh|Shubh|shubh punjabi official video|karan-aujla ap-dhillon sidhu-moose-wala punjabi-hip-hop",
        "jasmine-sandlas|Jasmine Sandlas||diljit-dosanjh punjabi karan-aujla",
        "satinder-sartaaj|Satinder Sartaaj||punjabi-folk sufi diljit-dosanjh",
        "masoom-sharma|Masoom Sharma||renuka-panwar haryanvi",
        "renuka-panwar|Renuka Panwar||masoom-sharma haryanvi",
        "pawan-singh|Pawan Singh|pawan singh bhojpuri official video|khesari bhojpuri",
        "khesari|Khesari Lal Yadav||pawan-singh bhojpuri",
        "raftaar|Raftaar||krsna badshah divine desi-hip-hop",
        "divine|DIVINE|divine rapper official video|emiway seedhe-maut raftaar desi-hip-hop",
        "seedhe-maut|Seedhe Maut||krsna divine raftaar desi-hip-hop",
        "krsna|KR\$NA||raftaar seedhe-maut emiway desi-hip-hop",
        "emiway|Emiway Bantai||divine krsna raftaar desi-hip-hop",
        "prateek-kuhad|Prateek Kuhad||anuv-jain local-train indian-indie acoustic",
        "local-train|The Local Train|the local train band official video|prateek-kuhad anuv-jain indian-indie rock",
        "anirudh|Anirudh Ravichander||yuvan ar-rahman sid-sriram kollywood tamil",
        "sid-sriram|Sid Sriram||anirudh ar-rahman tamil telugu",
        "yuvan|Yuvan Shankar Raja||anirudh ilaiyaraaja tamil kollywood",
        "ilaiyaraaja|Ilaiyaraaja|ilaiyaraaja song|ar-rahman yuvan tamil",
        "dsp|Devi Sri Prasad||thaman tollywood telugu",
        "thaman|Thaman S|thaman telugu video song|dsp anirudh tollywood telugu",
        "sushin-shyam|Sushin Shyam||malayalam anirudh vineeth-sreenivasan",
        "vineeth-sreenivasan|Vineeth Sreenivasan|vineeth sreenivasan song|malayalam sushin-shyam",
        "sanjith-hegde|Sanjith Hegde||kannada sid-sriram",
        "anupam-roy|Anupam Roy||bengali arijit-singh",
        "ajay-atul|Ajay-Atul|ajay atul song|marathi bollywood",
        "kinjal-dave|Kinjal Dave||gujarati garba",
        "zubeen-garg|Zubeen Garg||assamese bollywood",
        "sajjan-raj-vaidya|Sajjan Raj Vaidya||nepali indian-indie",
        "nusrat|Nusrat Fateh Ali Khan|nusrat fateh ali khan song|rahat-fateh-ali-khan qawwali sufi",
        "rahat-fateh-ali-khan|Rahat Fateh Ali Khan||nusrat atif-aslam sufi qawwali",
        "kailash-kher|Kailash Kher||sufi indian-folk rahat-fateh-ali-khan",
        "jagjit-singh|Jagjit Singh|jagjit singh ghazal song|ghulam-ali ghazal hariharan",
        "ghulam-ali|Ghulam Ali|ghulam ali ghazal song|jagjit-singh ghazal",
        "hariharan|Hariharan|hariharan song|ar-rahman ghazal jagjit-singh",
        "ravi-shankar|Pandit Ravi Shankar|anoushka shankar sitar official video|hindustani classical meditation",
        "hansraj-raghuwanshi|Hansraj Raghuwanshi||devotional jubin-nautiyal",
        "eminem|Eminem||kendrick-lamar drake hip-hop old-school-hip-hop",
        "kendrick-lamar|Kendrick Lamar||drake travis-scott hip-hop eminem",
        "travis-scott|Travis Scott||drake trap the-weeknd kendrick-lamar",
        "post-malone|Post Malone||the-weeknd drake pop",
        "billie-eilish|Billie Eilish||olivia-rodrigo lana-del-rey pop taylor-swift",
        "dua-lipa|Dua Lipa||dance-pop ariana-grande pop bruno-mars",
        "ariana-grande|Ariana Grande||dua-lipa taylor-swift pop justin-bieber",
        "olivia-rodrigo|Olivia Rodrigo||taylor-swift billie-eilish pop",
        "bruno-mars|Bruno Mars||ed-sheeran funk pop feel-good",
        "justin-bieber|Justin Bieber||shawn-mendes ed-sheeran pop",
        "shawn-mendes|Shawn Mendes||ed-sheeran justin-bieber pop",
        "one-direction|One Direction||shawn-mendes pop 2010s",
        "adele|Adele||taylor-swift sad heartbreak soul",
        "coldplay|Coldplay||imagine-dragons ed-sheeran rock radiohead",
        "imagine-dragons|Imagine Dragons||coldplay linkin-park rock",
        "linkin-park|Linkin Park||imagine-dragons metallica rock metal",
        "arctic-monkeys|Arctic Monkeys||tame-impala radiohead indie alternative",
        "tame-impala|Tame Impala||arctic-monkeys indie",
        "radiohead|Radiohead||arctic-monkeys alternative coldplay",
        "queen|Queen|queen band official video|the-beatles classic-rock michael-jackson",
        "the-beatles|The Beatles||queen classic-rock 70s",
        "metallica|Metallica||linkin-park metal",
        "michael-jackson|Michael Jackson||80s queen bruno-mars",
        "bob-marley|Bob Marley||reggae chill",
        "frank-ocean|Frank Ocean||sza the-weeknd rnb",
        "sza|SZA||frank-ocean rnb the-weeknd",
        "lana-del-rey|Lana Del Rey||billie-eilish taylor-swift indie",
        "alan-walker|Alan Walker||avicii martin-garrix edm gaming",
        "avicii|Avicii||alan-walker martin-garrix edm",
        "martin-garrix|Martin Garrix||avicii alan-walker edm",
        "hans-zimmer|Hans Zimmer|hans zimmer soundtrack|soundtracks classical piano",
        "blackpink|BLACKPINK||bts newjeans k-pop",
        "newjeans|NewJeans||blackpink bts k-pop",
        "stray-kids|Stray Kids||bts k-pop",
        "yoasobi|YOASOBI||j-pop anime",
        "bad-bunny|Bad Bunny||karol-g reggaeton latin",
        "karol-g|Karol G||bad-bunny shakira reggaeton",
        "shakira|Shakira||karol-g latin spanish",
        "burna-boy|Burna Boy||afrobeats amapiano",
        "amr-diab|Amr Diab||arabic",
        "stromae|Stromae||french",
    )

    private val byId = ALL.associateBy { it.id }
    /** Shown first when nothing is picked yet. */
    private val POPULAR = listOf("bollywood", "arijit-singh", "punjabi", "pop", "lofi", "karan-aujla", "romantic", "indian-indie", "taylor-swift", "90s-bollywood", "desi-hip-hop", "workout", "english", "the-weeknd")

    /** Null for an id this version does not know. */
    fun find(id: String): Taste? = byId[id] ?: if (id.startsWith(CUSTOM)) id.removePrefix(CUSTOM).let { Taste(id, it, Group.ARTISTS, "$it song official video") } else null

    fun custom(text: String): String {
        val name = text.trim().replace(Regex("""\s+"""), " ").replace(",", "").take(40)
            .let { n -> if (n == n.lowercase()) n.split(' ').joinToString(" ") { w -> w.replaceFirstChar { it.uppercase() } } else n }
        return ALL.firstOrNull { it.name.equals(name, true) }?.id ?: (CUSTOM + name)
    }

    fun search(text: String): List<Taste> {
        fun flat(s: String) = s.lowercase().filter { it.isLetterOrDigit() }
        val q = flat(text)
        if (q.isEmpty()) return emptyList()
        return ALL.filter { q in flat(it.name) }.sortedBy { !flat(it.name).startsWith(q) }
    }

    /** How well each unpicked taste goes with the picks; later picks count for more. */
    fun scores(picked: List<String>): Map<String, Double> {
        val out = HashMap<String, Double>()
        picked.asReversed().forEachIndexed { age, p ->
            val weight = if (age == 0) 2.0 else 1 / (1 + .15 * age)
            near(p).forEach { (id, s) -> if (id !in picked) out.merge(id, s * weight, Double::plus) }
        }
        return out
    }

    /** What belongs next to [id], best first: its own list, then whatever lists it. */
    private fun near(id: String): List<Pair<String, Double>> {
        val own = byId[id]?.related.orEmpty().mapIndexed { i, r -> r to 1 - .06 * i }
        val back = ALL.filter { id in it.related && own.none { o -> o.first == it.id } }.map { it.id to .45 - .03 * it.related.indexOf(id) }
        return own + back
    }

    /**
     * What the page shows. Picking something brings related choices closer, but nothing up to and including the last pick
     * of a list is ever touched, so a pick never moves or disappears.
     */
    data class Board(val picked: List<String>, val groups: Map<Group, List<String>>, val suggested: List<String>) {
        /** [from] is the group that was tapped; null when it was a suggestion or a search result. */
        fun toggle(id: String, from: Group? = null): Board {
            if (id in picked) return copy(picked = picked - id)
            if (picked.size >= MAX) return this
            val now = picked + id
            val scores = scores(now)
            val latest = scores(listOf(id))
            val home = find(id)?.group
            val next = groups.mapValues { (g, shown) ->
                // Groups above the tapped one stay as they are: a taller one would push the pick away from the finger.
                if (from != null && g < from) return@mapValues shown
                val list = if (g == home && id !in shown) insertAfterPicks(shown, picked, id) else shown
                val close = latest.keys.filter { it !in now && byId[it]?.group == g }.sortedByDescending { latest.getValue(it) + scores.getValue(it) / 10 }.take(5)
                bring(list, now, close)
            }
            return Board(now, next, bring(suggested, now, scores.entries.sortedByDescending { it.value }.map { it.key }.take(STRIP), STRIP))
        }

        fun showAll(g: Group) = copy(groups = groups + (g to (groups.getValue(g) + ALL.filter { it.group == g }.map { it.id }).distinct()))

        private fun frozen(list: List<String>, picks: List<String>) = list.indexOfLast { it in picks } + 1

        private fun insertAfterPicks(list: List<String>, picks: List<String>, id: String): List<String> = frozen(list, picks).let { n -> list.take(n) + id + list.drop(n) }

        private fun bring(list: List<String>, picks: List<String>, close: List<String>, room: Int = Int.MAX_VALUE): List<String> {
            val n = frozen(list, picks)
            val fixed = list.take(n)
            val tail = (close.filter { it !in fixed } + list.drop(n)).distinct()
            return fixed + if (room == Int.MAX_VALUE) tail else tail.take(room)
        }
    }

    private const val STRIP = 14

    fun board(saved: List<String>): Board {
        val picked = saved.filter { find(it) != null }.distinct()
        val scores = scores(picked)
        val groups = Group.entries.associateWith { g ->
            val all = ALL.filter { it.group == g }.map { it.id }
            val mine = picked.filter { find(it)?.group == g }
            val close = all.filter { it in scores && it !in mine }.sortedByDescending { scores[it] }.take(8)
            (mine + close + all.take(g.shown)).distinct()
        }
        val suggested = (scores.entries.sortedByDescending { it.value }.map { it.key } + POPULAR.filter { it !in picked }).distinct().take(STRIP)
        return Board(picked, groups, suggested)
    }

    /** Home shows a few picks at a time and changes them daily, so a long list of picks costs no more than a short one. */
    fun today(saved: List<String>, day: Long, count: Int = 6): List<Taste> {
        val known = saved.distinct().mapNotNull(::find)
        if (known.size <= count) return known
        val start = Math.floorMod(day * count, known.size.toLong()).toInt()
        return List(count) { known[(start + it) % known.size] }
    }
}
