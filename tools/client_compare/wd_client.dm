// Shows chosen places of the dumped world to a real client. Used by compare.py only, never by update.py.
// The client gets a bare mob with the renderers and the settings of a player that the site uses, see render.js, and no HUD.
#define WD_CLIENT_DIR "data/webdump/"

var/global/wd_client_done = FALSE

/client/New()
	if(!world.params["client"])
		return ..()
	mob = new /mob/wd_viewer(locate(1, 1, 2))
	return src

/mob/wd_viewer
	name = "viewer"
	simulated = FALSE
	density = FALSE
	anchored = TRUE
	invisibility = INVISIBILITY_ABSTRACT

/mob/wd_viewer/get_preference_value(preference)
	switch(preference)
		if(/datum/client_preference/exposurelevel)
			return GLOB.PREF_MED
		if(/datum/client_preference/glare)
			return GLOB.PREF_NO
	var/datum/client_preference/setting = get_client_preference(preference)
	return setting?.default_value

/mob/wd_viewer/Login()
	my_client = client
	client.images = null
	client.screen = list()
	client.view = world.params["view"] || "23x23"
	client.perspective = EYE_PERSPECTIVE
	client.show_popup_menus = FALSE
	set_sight(world.params["walls"] ? SEE_SELF : SEE_SELF|SEE_TURFS|SEE_MOBS|SEE_OBJS)
	set_see_invisible(SEE_INVISIBLE_LIVING)
	set_see_in_dark(8)
	AddDefaultRenderers()
	addtimer(new Callback(src, PROC_REF(wd_show)), 1 SECOND)

/mob/wd_viewer/Life()
	return

/// Waits until compare.py has taken the picture.
/mob/wd_viewer/proc/wd_shot(name)
	fdel(WD_CLIENT_DIR + "ready.txt")
	text2file(name, WD_CLIENT_DIR + "ready.txt")
	var/until = world.timeofday + 30 SECONDS
	while(!fexists(WD_CLIENT_DIR + "done_[name].txt") && world.timeofday < until)
		sleep(1)
	log_unit_test("WEBDUMP shot [name] [world.timeofday < until ? "taken" : "TIMED OUT"]")

/mob/wd_viewer/proc/wd_show()
	set waitfor = FALSE
	// a marker over the whole map: tells where the map is in the window and how it is scaled
	var/obj/marker = new
	marker.icon = 'icons/turf/space.dmi'
	marker.icon_state = "white"
	marker.color = "#ff00ff"
	marker.plane = 1000
	marker.screen_loc = "SOUTHWEST to NORTHEAST"
	client.screen += marker
	client.eye = locate(100, 100, 2)
	sleep(5 SECONDS)
	wd_shot("marker")
	client.screen -= marker
	for(var/line in splittext(file2text("data/wd_places.txt"), "\n"))
		var/list/place = splittext(trimtext(line), "\t")
		if(length(place) < 4)
			continue
		client.eye = locate(text2num(place[2]), text2num(place[3]), text2num(place[4]))
		client.update_skybox(TRUE)
		sleep(2 SECONDS)
		wd_shot(place[1])
	wd_client_done = TRUE

/datum/unit_test/webdump
	var/dumped = FALSE
	var/next_settling = 0

/// How the ship settles after the start: tells how long the dump should wait.
/datum/unit_test/webdump/proc/settling()
	var/list/states = list(0, 0, 0)
	for(var/obj/machinery/power/apc/A in SSmachines.machinery)
		states[A.charging + 1]++
	log_unit_test("WEBDUMP settling at [round(world.time / 10)] s: APC not charging [states[1]], charging [states[2]], full [states[3]]")

/datum/unit_test/webdump/check_result()
	if(world.time >= next_settling && world.time < 300 SECONDS)
		next_settling = world.time + 10 SECONDS
		settling()
	if(!dumped)
		. = ..()
		if(!. || !world.params["client"])
			return
		dumped = TRUE
		wd_view_samples()
		SSunit_tests.end_unit_tests = world.time + 60 MINUTES
	return wd_client_done

/// What the game counts as visible from random tiles. client_compare/view.py checks the walking view of the site with it.
/proc/wd_view_samples()
	var/list/out = list()
	for(var/i = 1 to 4000)
		if(length(out) >= 600)
			break
		var/turf/T = locate(rand(20, 180), rand(20, 180), world.params["run"] == "0" ? rand(2, 5) : rand(wd_station_maxz + 1, world.maxz))
		if(!istype(T, /turf/simulated) || T.opacity || T.density)
			continue
		var/blocked = FALSE
		for(var/atom/movable/A in T)
			if(A.opacity)
				blocked = TRUE
		if(blocked)
			continue
		var/list/row = list(T.x, T.y, T.z)
		for(var/turf/V in dview("19x15", T))
			row += V.x
			row += V.y
		out += jointext(row, "\t")
	text2file(jointext(out, "\n"), WD_CLIENT_DIR + "view.tsv")
