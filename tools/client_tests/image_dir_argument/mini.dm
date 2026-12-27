/world
	maxx = 9
	maxy = 8
	maxz = 1
	view = "9x8"
	turf = /turf/base
	name = "webmap_rules"
/turf/base
	icon = 'a.dmi'
	icon_state = "turf"
/obj/t
	icon = 'a.dmi'
	icon_state = "blank"
	layer = 3
/mob
	icon = null
/world/New()
	..()
	var/list/log_lines = list()
	var/x = 0
	for(var/d in list(1, 2, 4, 8, 5, 6, 9, 10))
		x++
		var/obj/t/P
		var/y = 8
		for(var/od in list(1, 2, 4, 8))   // rows 8..5: dir given as image() argument
			P = new(locate(x, y--, 1)); P.dir = d; P.overlays += image('a.dmi', "four", dir = od)
		P = new(locate(x, 4, 1)); P.dir = d
		var/image/V = image('a.dmi', "four"); V.dir = 1; P.overlays += V            // row 4: dir set as var
		P = new(locate(x, 3, 1)); P.dir = d; P.overlays += image('a.dmi', "blank", dir = 1)
		var/image/N = image('a.dmi', "blank", dir = 1); N.overlays += image('a.dmi', "four"); P.overlays += N   // row 3: nested in arg-dir
		P = new(locate(x, 2, 1)); P.dir = d; var/icon/IC = new('a.dmi', "four", 1); P.overlays += IC            // row 2: icon() with dir
	var/obj/t/A = new(locate(9, 1, 1)); A.overlays += image('a.dmi', "four", dir = 1)
	var/obj/t/B = new(locate(9, 2, 1)); var/image/W = image('a.dmi', "four"); W.dir = 1; B.overlays += W
	for(var/obj/t/O in list(A, B))
		for(var/image/I as anything in O.overlays)
			log_lines += "ref=\ref[I] icon=[I.icon] iconref=\ref[I.icon] state=[I.icon_state] dir=[I.dir]"
	world.log << jointext(log_lines, "\n")
