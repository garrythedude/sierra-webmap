/world
	maxx = 9
	maxy = 8
	maxz = 1
	view = "9x8"
	name = "webmap_rules"
/turf
	icon = null
/obj/t
	icon = 'a.dmi'
	icon_state = "white"
	layer = 3
	plane = 2
/obj/master
	plane = 2
	appearance_flags = PLANE_MASTER
	screen_loc = "1,1"
/mob
	icon = null
/mob/Login()
	..()
	var/obj/master/M = new
	M.filters += filter(type = "blur", size = 20)
	client.screen += M
/world/New()
	..()
	for(var/x = 4 to 7) for(var/y = 1 to 8) new /obj/t(locate(x, y, 1))
	for(var/x = 4 to 7) for(var/y = 1 to 8)
		var/obj/t/O = new(locate(x, y, 1)); O.pixel_x = 16
		O = new(locate(x, y, 1)); O.pixel_y = 16
		O = new(locate(x, y, 1)); O.pixel_x = 16; O.pixel_y = 16
