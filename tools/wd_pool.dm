// Finds the away sites that a round can have without an admin and loads them in batches, each on its own z-levels.
// World params: run (0 = the station, no away sites, 1 = away sites of the rotation), from, to (slice of the list).
// There is no list of the rotation in the game: every round /datum/map/proc/build_away_sites() picks sites by budget, cost,
// weight, flags, bans, players online and the blacklist in config, and mods change it. So these rules are not repeated here:
// awaycheck_rehearse() runs that very proc many times with the loading of maps switched off and writes down what comes up.
// The site shows it as the chance of a map. update.py lets the proc into a unit test build. build.py reads the AWAYCHECK lines of the log.
#define AWAYCHECK_RUN (text2num(world.params["run"]) || 0)
#define AWAYCHECK_ROUNDS 1000   // for every number of players
#define AWAYCHECK_ONLINE 100    // rounds are played with 0 to this many players: some sites need a crew of their own
#define AWAYCHECK_STEP 10

var/global/list/awaycheck_pool = list()     // templates of the rotation
var/global/list/awaycheck_drops             // site = in how many rounds it came up; null when maps are loaded for real

/proc/awaycheck_paths(datum/map_template/MT)
	return jointext(MT.mappaths, ", ")

/datum/map_template/ruin/away_site/load_new_z(no_changeturf = TRUE)
	if(awaycheck_drops)
		awaycheck_drops[src]++
		return TRUE
	return ..()

/// While awaycheck_drops is a list, build_away_sites() is the one of the game and load_new_z() only counts.
/datum/map/sierra/proc/awaycheck_rehearse()
	var/started = world.timeofday
	var/usual = min_offmap_players
	var/list/drops = list()    // site = in how many rounds it came up, for every number of players
	rand_seed(1)    // every server must get the same list, they load slices of it
	for(var/online = 0 to AWAYCHECK_ONLINE step AWAYCHECK_STEP)
		awaycheck_drops = list()
		for(var/i = 1 to AWAYCHECK_ROUNDS)
			min_offmap_players = usual - online
			build_away_sites()
		for(var/name in SSmapping.away_sites_templates)
			var/A = SSmapping.away_sites_templates[name]
			LAZYADD(drops[A], awaycheck_drops[A] || 0)
			if(awaycheck_drops[A])
				awaycheck_pool |= A
		loaded_away_site_ids = list()
	rand_seed(world.timeofday)
	min_offmap_players = usual
	awaycheck_drops = null
	if(world.maxz != wd_station_maxz)
		CRASH("the rehearsal has loaded a map")
	for(var/name in SSmapping.away_sites_templates)
		var/datum/map_template/ruin/away_site/A = SSmapping.away_sites_templates[name]
		log_unit_test("AWAYCHECK POOL AWAY [(A in awaycheck_pool) ? "POOL" : "MANUAL"] '[A.name]' ([A.type]) rounds=[jointext(drops[A], ",")] cost=[A.spawn_cost] players=[A.player_cost] weight=[A.spawn_weight] files: [awaycheck_paths(A)]")
	log_unit_test("AWAYCHECK POOL DONE [length(awaycheck_pool)] of [length(SSmapping.away_sites_templates)] in [AWAYCHECK_ROUNDS] rounds for every [AWAYCHECK_STEP] players, budget [away_site_budget], took [(world.timeofday - started) / 10] s")

/proc/awaycheck_load(datum/map_template/MT)
	var/z_first = world.maxz + 1
	log_unit_test("AWAYCHECK BEGIN AWAY '[MT.name]' ([MT.type]) tallness=[MT.tallness] size=[MT.width]x[MT.height] files: [awaycheck_paths(MT)]")
	// No try/catch: a runtime stops only the failed proc, like in a real round.
	var/result = MT.load_new_z()
	if(Master.map_loading)
		log_unit_test("AWAYCHECK STATE '[MT.name]': Master.map_loading left TRUE after load, resetting")
		Master.StopLoadingMap()
	if(GLOB.use_preloader)
		log_unit_test("AWAYCHECK STATE '[MT.name]': GLOB.use_preloader left TRUE (target [GLOB._preloader?.target_path]), resetting")
		GLOB.use_preloader = FALSE
	log_unit_test("AWAYCHECK END AWAY '[MT.name]' z=[z_first]-[world.maxz] result=[isnull(result) ? "null" : result]")

/datum/map/sierra/build_away_sites()
	if(awaycheck_drops)
		return ..()
	report_progress("AWAYCHECK: run [AWAYCHECK_RUN], station z-levels end at [world.maxz]")
	log_unit_test("AWAYCHECK STATION z=1-[world.maxz]")
	wd_station_maxz = world.maxz
	awaycheck_rehearse()
	if(AWAYCHECK_RUN)
		for(var/datum/map_template/ruin/away_site/A in wd_slice(awaycheck_pool))
			loaded_away_site_ids += A.id
			awaycheck_load(A)
	log_unit_test("AWAYCHECK away sites done, maxz=[world.maxz]")

// The site has no exoplanets and no ruins: both are random in every round.
/datum/map/sierra/build_exoplanets()
	log_unit_test("AWAYCHECK: exoplanets are not generated")

/datum/controller/subsystem/unit_tests/load_map_templates()
	log_unit_test("Map Templates Loaded")
