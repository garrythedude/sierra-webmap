/world
	maxx = 2
	maxy = 2
	maxz = 1
/obj/t
	icon = 'a.dmi'
/proc/rd(X)
	var/obj/t/P = new(locate(1, 1, 1))
	P.overlays += X
	for(var/image/I as anything in P.overlays)
		return "[I.dir]"
/world/New()
	..()
	var/image/U = image('a.dmi', "four")
	var/image/F = image('a.dmi', "four", dir = 2)
	var/obj/t/H = new(locate(2, 2, 1))
	H.overlays += U.appearance
	H.overlays += F.appearance
	var/n = 0
	for(var/X in H.overlays)
		n++
		var/image/a = image(X)
		var/image/b = new; b.appearance = X
		var/mutable_appearance/c = new(X); c.dir = 1
		var/mutable_appearance/e = new(X)
		var/image/f = new; f.appearance = X; f.dir = 1
		var/image/g = image(X); g.dir = 4
		var/mutable_appearance/h = new(X); h.dir = 2
		world.log << "[n == 1 ? "unset" : "fixed"] ref=\ref[X] a=[rd(a)] b=[rd(b)] c=[rd(c)] e=[rd(e)] f=[rd(f)] g=[rd(g)] h=[rd(h)] happ=[rd(h.appearance)] capp=[rd(c.appearance)] fapp=[rd(f.appearance)] href=\ref[h.appearance]"
