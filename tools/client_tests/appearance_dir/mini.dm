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
/proc/variant(row)
	var/image/I
	switch(row)
		if(8)
			I = image('a.dmi', "four"); return I.appearance
		if(7)
			I = image('a.dmi', "four", dir = 2); return I.appearance
		if(6)
			I = image('a.dmi', "four", dir = 1); return I.appearance
		if(5)
			I = image('a.dmi', "four"); I.dir = 1; return I.appearance
		if(4)
			var/mutable_appearance/M = new; M.icon = 'a.dmi'; M.icon_state = "four"; return M
		if(3)
			var/mutable_appearance/M = new; M.icon = 'a.dmi'; M.icon_state = "four"; M.dir = 1; return M
		if(2)
			var/mutable_appearance/M = new(image('a.dmi', "four", dir = 1)); return M.appearance
		if(1)
			I = image('a.dmi', "four", dir = 8); var/image/J = new; J.appearance = I; return J
/world/New()
	..()
	var/x = 0
	for(var/d in list(1, 2, 4, 8, 5, 6, 9, 10))
		x++
		for(var/row = 1 to 8)
			var/obj/t/P = new(locate(x, row, 1)); P.dir = d; P.overlays += variant(row)
			for(var/image/I as anything in P.overlays)
				if(x == 1 || x == 3) world.log << "row=[row] parent=[d] read_dir=[I.dir] ref=\ref[I]"
