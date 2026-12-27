#define DIRS list(1, 2, 4, 8, 5, 6, 9, 10)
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
/mob/Login()
	client.perspective = EYE_PERSPECTIVE
	client.eye = locate(5, 4, 1)
/proc/ov(st, d = 2, col = null, fl = 0, ic = 'a.dmi')
	var/image/I = image(ic, st)
	I.dir = d
	I.color = col
	I.appearance_flags = fl
	return I
/world/New()
	..()
	var/x = 0
	for(var/d in DIRS)
		x++
		for(var/row = 1 to 4)
			var/obj/t/O = new(locate(x, 9 - row, 1))
			O.dir = d
			switch(row)
				if(1) O.overlays += ov("four", 2)
				if(2) O.overlays += ov("four", 1)
				if(3) O.overlays += ov("four", 8)
				if(4) O.icon_state = "four"
	var/obj/t/P
	// row 5 (y 4): colour
	P = new(locate(1, 4, 1)); P.color = "#ff0000"; P.overlays += ov("white")
	P = new(locate(2, 4, 1)); P.color = "#ffff00"; P.overlays += ov("white", 2, "#00ffff")
	P = new(locate(3, 4, 1)); P.color = "#808080"; P.overlays += ov("white", 2, "#808080")
	P = new(locate(4, 4, 1)); P.color = "#ff0000"; P.overlays += ov("white", 2, "#00ff00", RESET_COLOR)
	P = new(locate(5, 4, 1)); P.alpha = 128; P.overlays += ov("white")
	P = new(locate(6, 4, 1)); P.color = list(0,1,0, 0,0,1, 1,0,0); P.overlays += ov("white", 2, "#ff0000")
	P = new(locate(7, 4, 1)); P.color = "#ff0000"; P.overlays += ov("white", 2, list(0,1,0, 0,0,1, 1,0,0))
	P = new(locate(8, 4, 1)); P.color = "#00ff00"; P.underlays += ov("white")
	// row 6 (y 3): icon_state fallbacks
	P = new(locate(1, 3, 1)); P.icon_state = "white"; P.icon = 'a.dmi'; P.overlays += ov(null, 2, null, 0, 'b.dmi')
	P = new(locate(2, 3, 1)); P.icon_state = "white"; P.overlays += ov(null, 2, null, 0, 'c.dmi')
	P = new(locate(3, 3, 1)); P.overlays += ov("nope", 2, null, 0, 'b.dmi')
	P = new(locate(4, 3, 1)); P.overlays += ov("nope", 2, null, 0, 'c.dmi')
	P = new(locate(5, 3, 1)); P.icon = 'b.dmi'; P.icon_state = "nope"
	P = new(locate(6, 3, 1)); P.overlays += icon('b.dmi'); P.icon_state = "white"
	P = new(locate(7, 3, 1)); P.icon_state = "white"; P.overlays += 'b.dmi'
	P = new(locate(8, 3, 1)); P.icon_state = "white"; P.overlays += "grey"
	// row 7 (y 2): transforms, nesting
	P = new(locate(1, 2, 1)); P.transform = turn(matrix(), 90); P.overlays += ov("bar")
	P = new(locate(2, 2, 1)); P.icon_state = "bar"; P.transform = turn(matrix(), 90)
	var/image/I = ov("bar"); I.transform = turn(matrix(), 90)
	P = new(locate(3, 2, 1)); P.transform = turn(matrix(), 90); P.overlays += I
	I = ov("bar"); I.pixel_x = 8
	P = new(locate(4, 2, 1)); P.transform = turn(matrix(), 90); P.overlays += I
	P = new(locate(5, 2, 1)); P.icon_state = "bar"; P.transform = turn(matrix(), 90); P.pixel_x = 8
	I = ov("blank", 4); I.overlays += ov("four", 2)
	P = new(locate(6, 2, 1)); P.dir = 1; P.overlays += I
	I = ov("blank", 2); I.overlays += ov("four", 2)
	P = new(locate(7, 2, 1)); P.dir = 1; P.overlays += I
	P = new(locate(8, 2, 1)); P.dir = 4; P.overlays += ov("four", 2, null, KEEP_APART)
	// row 8 (y 1): eight-dir state with overlay default dir
	x = 0
	for(var/d in DIRS)
		x++
		P = new(locate(x, 1, 1)); P.dir = d; P.overlays += ov("eight", 2)
