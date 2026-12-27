// Lamp glare: filter(type = "radial_blur", size = 0.03) on squares at different distances from the middle. Renderers are copies of code/__defines/_renderer.dm and bloom_light.
/world
	maxx = 23
	maxy = 23
	maxz = 1
	view = "23x23"
	name = "webmap_rules"
	turf = /turf/base
/turf/base
	icon = 'a.dmi'
	icon_state = "white"
	color = "#000000"
	New()
		if((x == 1 && y == 1) || (x == 23 && y == 23)) { var/obj/t/C = new(src); C.transform = matrix(2, 0, 0, 0, 2, 0); C.icon_state = "white"; C.color = "#ff00ff"; C.plane = 1000 }
/obj/t
	icon = 'a.dmi'
	icon_state = "blank"
	layer = 3
	plane = 1
/mob
	icon = null
/obj/master
	appearance_flags = PLANE_MASTER | NO_CLIENT_COLOR
	screen_loc = "1,1"
/mob/Login()
	client.eye = locate(12, 12, 1)
	client.perspective = EYE_PERSPECTIVE
	sight = SEE_TURFS|SEE_OBJS|SEE_MOBS
	var/obj/master/M = new; M.plane = 1; client.screen += M
	M = new; M.plane = 700; M.render_target = "*emissive"; M.filters += filter(type = "color", color = list(0,0,0,1/3, 0,0,0,1/3, 0,0,0,1/3, 0,0,0,0, 1,1,1,0)); client.screen += M
	M = new; M.plane = 8; M.filters += filter(type = "radial_blur", size = 0.03); client.screen += M
	M = new; M.plane = 5; M.blend_mode = BLEND_MULTIPLY; M.filters += filter(type = "alpha", render_source = "*emissive", flags = MASK_INVERSE); client.screen += M
	M = new; M.plane = 7; M.blend_mode = BLEND_ADD; M.filters += filter(type = "bloom", threshold = "#aaaaaa", size = 3, offset = 2, alpha = 100); client.screen += M
/proc/ov(st, col = null, pl = FLOAT_PLANE, fl = 0, al = 255, la = FLOAT_LAYER, px = 0)
	var/image/I = image('a.dmi', st)
	I.color = col; I.appearance_flags = fl; I.plane = pl; I.alpha = al; I.layer = la; I.pixel_x = px
	return I
/proc/at(x, y, st = "blank", col = null, fl = 0)
	var/obj/t/O = new(locate(x, y, 1)); O.icon_state = st; O.color = col; O.appearance_flags = fl
	return O
/world/New()
	..()
	for(var/d in list(0, 2, 4, 7, 10))
		var/obj/t/O = at(12 + d, 12); O.overlays += ov("white", null, 8)
	for(var/d in list(3, 6, 9))
		var/obj/t/O = at(12, 12 + d); O.overlays += ov("white", "#ff0000", 8)
	for(var/d in list(3, 7))
		var/obj/t/O = at(12 - d, 12 - d); O.overlays += ov("white", "#00ff00", 8)
