// Lamp bloom, KEEP_TOGETHER with other planes, emissive mask. Renderers are copies of code/__defines/_renderer.dm and bloom_light.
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
	var/obj/t/O
	// y 21: bloom of a 16x16 square: white, #c8c8c8, #aaaaaa, #a0a0a0, red, yellow, half transparent white
	var/x = 2
	for(var/c in list("#ffffff", "#c8c8c8", "#ababab", "#a0a0a0", "#ff0000", "#ffff00", "#ffb000"))
		O = at(x, 21); O.overlays += ov("white", c, 7); x += 3
	O = at(2, 18); O.overlays += ov("white", null, 7, 0, 128)
	O = at(5, 18); O.overlays += ov("bar", null, 7)
	O = at(8, 18, "white", "#404040"); O.overlays += ov("white", "#00ff00", 7)
	// y 15: KEEP_TOGETHER and planes
	O = at(2, 15, "grey", null, KEEP_TOGETHER); O.overlays += ov("bar", "#00ff00", 7)
	O = at(5, 15, "grey", null, KEEP_TOGETHER); O.overlays += ov("bar", "#00ff00", 7, KEEP_APART)
	O = at(8, 15, "grey", null, 0); O.overlays += ov("bar", "#00ff00", 7)
	O = at(11, 15, "white", null, KEEP_TOGETHER); O.alpha = 128; O.overlays += ov("white", "#ff0000", FLOAT_PLANE, 0, 255, FLOAT_LAYER, 8)
	O = at(14, 15, "white", null, 0); O.alpha = 128; O.overlays += ov("white", "#ff0000", FLOAT_PLANE, 0, 255, FLOAT_LAYER, 8)
	O = at(17, 15, "white", "#ff0000", KEEP_TOGETHER); O.overlays += ov("bar", "#00ff00", FLOAT_PLANE, RESET_COLOR)
	O = at(20, 15, "white", "#ff0000", KEEP_TOGETHER); O.overlays += ov("bar", "#00ff00", FLOAT_PLANE, RESET_COLOR|KEEP_APART)
	// y 12: KEEP_TOGETHER and layers: overlay layer 5 of an object at layer 3, a grey object at layer 4 on the same tile
	O = at(2, 12, "white", "#0000ff", KEEP_TOGETHER); O.overlays += ov("bar", "#00ff00", FLOAT_PLANE, RESET_COLOR, 255, 5); O = at(2, 12, "grey"); O.layer = 4; O.pixel_x = 8
	O = at(5, 12, "white", "#0000ff", 0); O.overlays += ov("bar", "#00ff00", FLOAT_PLANE, RESET_COLOR, 255, 5); O = at(5, 12, "grey"); O.layer = 4; O.pixel_x = 8
	O = at(8, 12, "white", null, KEEP_TOGETHER); O.alpha = 128; O.overlays += ov("bar", "#00ff00", FLOAT_PLANE, RESET_ALPHA)
	O = at(11, 12, "white", null, 0); O.alpha = 128; O.overlays += ov("bar", "#00ff00", FLOAT_PLANE, RESET_ALPHA)
	O = at(14, 12, "white", null, KEEP_TOGETHER); O.overlays += ov("bar", "#00ff00", 700)
	// y 9: emissive mask in the dark: full, half transparent, half over a blocker, blocker over full, transparent white emissive
	for(var/X = 1 to 23) for(var/Y = 7 to 10)
		O = at(X, Y, "white", "#202020"); O.plane = 5; O.transform = matrix(2, 0, 0, 0, 2, 0)
	var/list/em = list(0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,1, 1,1,1,0)
	var/list/block = list(0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,1, 0,0,0,0)
	O = at(2, 9, "white"); O.overlays += ov("white", em, 700, KEEP_APART|KEEP_TOGETHER|RESET_COLOR)
	O = at(5, 9, "white"); O.overlays += ov("white", em, 700, KEEP_APART|KEEP_TOGETHER|RESET_COLOR, 128)
	O = at(8, 9, "white"); O.overlays += ov("white", block, 700, KEEP_APART|KEEP_TOGETHER|RESET_COLOR); O.overlays += ov("white", em, 700, KEEP_APART|KEEP_TOGETHER|RESET_COLOR, 128)
	O = at(11, 9, "white"); O.overlays += ov("white", em, 700, KEEP_APART|KEEP_TOGETHER|RESET_COLOR); O.overlays += ov("bar", block, 700, KEEP_APART|KEEP_TOGETHER|RESET_COLOR)
	O = at(14, 9, "white"); O.overlays += ov("white", em, 700, KEEP_APART|KEEP_TOGETHER|RESET_COLOR); O.overlays += ov("bar", block, 700, KEEP_APART|KEEP_TOGETHER|RESET_COLOR, 128)
	O = at(17, 9, "white")
	// y 5: same layer on neighbour tiles, wide sprites: which one is on top
	O = at(5, 5, "white", "#ff0000"); O.transform = matrix(3, 0, 0, 0, 3, 0)
	O = at(6, 5, "white", "#00ff00"); O.transform = matrix(3, 0, 0, 0, 3, 0)
	O = at(5, 4, "white", "#0000ff"); O.transform = matrix(3, 0, 0, 0, 3, 0)
	O = at(13, 4, "white", "#0000ff"); O.transform = matrix(3, 0, 0, 0, 3, 0)
	O = at(14, 5, "white", "#00ff00"); O.transform = matrix(3, 0, 0, 0, 3, 0)
	O = at(13, 5, "white", "#ff0000"); O.transform = matrix(3, 0, 0, 0, 3, 0)
