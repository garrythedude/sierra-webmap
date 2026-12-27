// Which of two sprites with the same layer is on top; what the bloom threshold looks at. Renderers are copies of code/__defines/_renderer.dm and bloom_light.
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
	M = new; M.plane = 6; M.blend_mode = BLEND_ADD; M.filters += filter(type = "blur", size = 20); client.screen += M
	M = new; M.plane = 5; M.blend_mode = BLEND_MULTIPLY; M.filters += filter(type = "alpha", render_source = "*emissive", flags = MASK_INVERSE); client.screen += M
	M = new; M.plane = 7; M.blend_mode = BLEND_ADD; M.filters += filter(type = "bloom", threshold = "#aaaaaa", size = 3, offset = 2, alpha = 100); client.screen += M
/proc/ov(st, col = null, pl = FLOAT_PLANE, fl = 0, al = 255, la = FLOAT_LAYER, px = 0)
	var/image/I = image('a.dmi', st)
	I.color = col; I.appearance_flags = fl; I.plane = pl; I.alpha = al; I.layer = la; I.pixel_x = px
	return I
/proc/at(x, y, st = "blank", col = null, fl = 0)
	var/obj/t/O = new(locate(x, y, 1)); O.icon_state = st; O.color = col; O.appearance_flags = fl
	return O
/proc/big(x, y, col, px = 0, py = 0)
	var/obj/t/O = at(x, y, "white", col); O.transform = matrix(3, 0, 0, 0, 3, 0); O.pixel_x = px; O.pixel_y = py
	return O
/world/New()
	..()
	var/obj/t/O
	// y 21: bloom source colours
	var/x = 2
	for(var/c in list("#ff6000", "#aa0000", "#ac0000", "#606080", "#50b050", "#ffffff10", "#ffffff40"))
		O = at(x, 21); O.overlays += ov("white", c, 7); x += 3
	// y 17: two lamps next to each other, lamp over a lamp, half transparent lamp over a lamp
	O = at(2, 17); O.overlays += ov("white", null, 7); O = at(3, 17); O.overlays += ov("white", null, 7, 0, 255, FLOAT_LAYER, -12)
	O = at(6, 17); O.overlays += ov("white", "#ff0000", 7); O.overlays += ov("bar", "#00ff00", 7)
	// y 13: tile order against pixel offsets
	big(3, 13, "#ff0000", 0, 20); big(3, 14, "#00ff00", 0, -20)
	big(7, 14, "#00ff00", 0, -20); big(7, 13, "#ff0000", 0, 20)
	big(11, 13, "#ff0000", 20, 0); big(12, 13, "#00ff00", -20, 0)
	big(16, 13, "#00ff00", -20, 0); big(15, 13, "#ff0000", 20, 0)
	big(19, 13, "#ff0000", 0, 0); O = big(20, 14, "#00ff00", 0, 0)
	// y 9: contents order on one tile: red made first, then green; then red leaves and comes back
	big(3, 9, "#ff0000", -8, 0); big(3, 9, "#00ff00", 8, 0)
	O = big(7, 9, "#ff0000", -8, 0); big(7, 9, "#00ff00", 8, 0); O.loc = locate(20, 2, 1); O.loc = locate(7, 9, 1)
	// overlay with a layer of its own against an object of the next tile with the same layer
	O = at(11, 9); O.layer = 2; O.overlays += ov("white", "#ff0000", FLOAT_PLANE, 0, 255, 3); O.transform = matrix(3, 0, 0, 0, 3, 0); big(12, 9, "#00ff00")
	O = at(16, 9); O.layer = 2; O.overlays += ov("white", "#ff0000", FLOAT_PLANE, 0, 255, 3); O.transform = matrix(3, 0, 0, 0, 3, 0); big(15, 9, "#00ff00")
	// y 5: two additive cones on plane 6: the sum is cut before the blur
	for(var/i = 1 to 3) { O = at(4, 4); O.transform = matrix(6, 0, 0, 0, 6, 0); O.overlays += ov("white", "#808080", 6) }
	for(var/i = 1 to 3) { O = at(14, 4); O.transform = matrix(6, 0, 0, 0, 6, 0); var/image/I = ov("white", "#808080", 6); I.blend_mode = BLEND_ADD; O.overlays += I }
