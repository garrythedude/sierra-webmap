// What decides which of two sprites with the same layer is on top. Red is A, green is B; run.py prints nothing, look at read.py. Renderers are copies of code/__defines/_renderer.dm and bloom_light.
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
		if((x == 1 && y == 1) || (x == 23 && y == 23)) { var/obj/t/C = new(src); C.icon_state = "white"; C.color = "#ff00ff"; C.plane = 1000 }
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
/proc/sq(x, y, col, px = 0, py = 0, la = 3, ic = 'a.dmi')
	var/obj/t/O = new; O.icon = ic; O.icon_state = "white"; O.color = col; O.layer = la; O.pixel_x = px; O.pixel_y = py; O.loc = locate(x, y, 1)
	return O
#define R "#ff0000"
#define G "#00ff00"
/world/New()
	..()
	var/obj/t/O
	var/image/I
	// y 21: same tile
	sq(2, 21, R); sq(2, 21, G)                       // 1 no offset, B last
	O = sq(5, 21, R); sq(5, 21, G); O.loc = locate(1, 2, 1); O.loc = locate(5, 21, 1)   // 2 A comes back last
	sq(8, 21, R, 4); sq(8, 21, G)                    // 3 A is 4 to the right
	sq(11, 21, R); sq(11, 21, G, 4)                  // 4 B is 4 to the right
	sq(14, 21, R); sq(14, 21, G, -4, 1)              // 5 B left and 1 up
	sq(17, 21, R); sq(17, 21, G, 4, -1)              // 6 B right and 1 down
	O = sq(20, 21, R); O.pixel_z = -10; sq(20, 21, G)   // 7 A pixel_z down
	// y 17
	sq(2, 17, R, 0, 0, 3, 'big.dmi'); sq(3, 17, G)   // 8 A 64x64, B on the next tile to the right
	sq(6, 17, R, 0, 0, 3, 'big.dmi'); sq(6, 18, G)   // 9 A 64x64, B on the tile above
	sq(10, 17, R, -16, -16, 3, 'big.dmi'); sq(10, 17, G)   // 10 A 64x64 centred on B
	sq(14, 17, G); sq(14, 17, R, -16, -16, 3, 'big.dmi')   // 11 the same, A last
	O = sq(18, 17, "#404040"); I = ov("white", R, FLOAT_PLANE, RESET_COLOR); I.pixel_y = -10; O.overlays += I; sq(18, 17, G, 0, -5)   // 12 float overlay 10 down against B 5 down
	// y 13
	O = sq(2, 13, "#404040", 0, 0, 2); I = ov("white", R, FLOAT_PLANE, RESET_COLOR, 255, 3); I.pixel_y = -10; O.overlays += I; sq(2, 13, G, 0, -5)   // 13 the same, overlay with layer 3 of its own
	O = sq(6, 13, "#404040", 0, -20, 2); I = ov("white", R, FLOAT_PLANE, RESET_COLOR, 255, 3); I.pixel_y = 20; O.overlays += I; sq(6, 13, G, 0, -5)   // 14 parent 20 down, overlay back at 0
	O = sq(10, 13, "#404040", 0, 0, 2); I = ov("white", R, FLOAT_PLANE, RESET_COLOR, 255, 3); O.overlays += I; sq(10, 13, G)   // 15 own layer, no offsets, B last
	sq(14, 13, G); O = sq(14, 13, "#404040", 0, 0, 2); I = ov("white", R, FLOAT_PLANE, RESET_COLOR, 255, 3); O.overlays += I   // 16 own layer, no offsets, A last
	O = sq(18, 13, R); O.transform = matrix(1, 0, 0, 0, 1, -10); sq(18, 13, G, 0, -5)   // 17 A moved 10 down by transform
	// y 9
	var/turf/T = locate(2, 9, 1); T.icon_state = "white"; T.color = R; T.layer = 3; T.plane = 1; sq(2, 9, G)   // 18 turf against object
	T = locate(6, 9, 1); T.color = R; T.layer = 3; T.plane = 1; T = locate(7, 9, 1); T.color = G; T.layer = 3; T.plane = 1; T.pixel_x = -8   // 19 two turfs, B shifted over A
	T = locate(10, 9, 1); T.color = R; T.layer = 3; T.plane = 1; T.pixel_y = -8; sq(10, 9, G)   // 20 turf 8 down against object
	O = sq(14, 9, R); O.icon = 'big.dmi'; O.transform = matrix(0.5, 0, 0, 0, 0.5, 0); sq(14, 9, G, 16, 16)   // 21 big icon made small by transform, B in its middle
