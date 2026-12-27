// Web map dump: writes the look of every atom of the chosen z-levels after init.
// Then it turns on every lamp and writes what has changed: the light and the look of lamps, switches and their copies.
// With them go pipes and the machines on them as they look with the floor taken off, and the pipes that every machine is joined to.
// Needs UNIT_TEST and wd_pool.dm (map loading). World params: run (0 station, 1 away sites of the
// rotation), from, to (slice of the list of sites), lamps=0 (leave the lamps alone).
/datum/unit_test
	disabled = TRUE
	why_disabled = "WEBDUMP run"

var/global/wd_station_maxz = 0
var/global/list/wd_seen = list()
var/global/list/wd_icons = list()
var/global/list/wd_buf = list()
var/global/list/wd_text = list()
var/global/obj/wd_probe/wd_probe
/// Starts the ids of looks. BYOND gives the id of a look that is gone to a new one, so the second part of the dump has its own ids.
var/global/wd_part = ""
/// Things that change with the lamps, each with its place in the dump: "x y z number on the tile".
var/global/list/wd_lamps = list()
/// Pipes, the machines on them and meters, each with its place in the dump.
var/global/list/wd_pipes = list()
/// TRUE while pipes are drawn as if there was no floor over them.
var/global/wd_bare = FALSE
/// The light of every tile that has any: lighting overlay = text.
var/global/list/wd_lights = list()
/// Things the site does not draw, for the log.
var/global/list/wd_count = list("maptext" = 0, "vis_contents" = 0, "particles" = 0)

/obj/wd_probe
	simulated = FALSE

// Lamps are as the map has them: no bulb breaks at the start or burns out later by chance. Lamps with spawn_broken stay broken.
/obj/item/light
	broken_chance = 0

/obj/item/light/bulb
	broken_chance = 0

/obj/item/light/switch_on()
	return status

/turf/is_plating()
	return wd_bare || ..()

/turf/simulated/floor/is_plating()
	return wd_bare || ..()

/turf/simulated/floor/fixed/is_plating()
	return wd_bare || ..()

/proc/wd_slice(list/L)
	var/first = text2num(world.params["from"]) || 1
	var/last = min(text2num(world.params["to"]) || length(L), length(L))
	log_unit_test("WEBDUMP slice [first]-[last] of [length(L)]")
	if(first > last)
		return list()
	return L.Copy(first, last + 1)

/proc/wd_flush()
	if(length(wd_buf))
		text2file(jointext(wd_buf, "\n") + "\n", "data/webdump/dump.tsv")
		wd_buf.Cut()

/// Index of a type, name or area name. Written once.
/proc/wd_index(text)
	text = replacetext(replacetext(replacetext("[text]", "\improper", ""), "\proper", ""), "\n", " ")
	text = replacetext(text, "\t", " ")
	. = wd_text[text]
	if(!.)
		. = length(wd_text) + 1
		wd_text[text] = .
		wd_buf += "S\t[.]\t[text]"

/proc/wd_ref(datum/D)
	return wd_part + copytext("\ref[D]", 4, -1)

/proc/wd_list(list/L)
	var/list/out = list()
	for(var/O in L)
		out += wd_app(O)
	return jointext(out, ",")

/// Whether an overlay keeps its own dir. Otherwise the client uses the dir of the atom that holds it.
/proc/wd_fixed_dir(image/I)
	if(!I.dir)
		return FALSE
	var/mutable_appearance/M = new(I)
	M.dir = I.dir
	wd_probe.overlays.Cut()
	wd_probe.overlays += M
	for(var/image/O as anything in wd_probe.overlays)
		. = !!O.dir
	wd_probe.overlays.Cut()

/proc/wd_app(image/I)
	if(!I)
		return ""
	var/id = wd_ref(I)
	if(wd_seen[id])
		return id
	wd_seen[id] = TRUE
	var/ic = "[I.icon]"
	if(!ic && I.icon)
		ic = "gen:[wd_ref(I.icon)]"
		if(!wd_icons[ic])
			wd_icons[ic] = TRUE
			fcopy(I.icon, "data/webdump/gen/[copytext(ic, 5)].dmi")
	var/matrix/M = I.transform
	var/tr = M ? "[M.a],[M.b],[M.c],[M.d],[M.e],[M.f]" : ""
	var/ov = wd_list(I.overlays)
	var/un = wd_list(I.underlays)
	var/list/fi = list()
	for(var/F in I.filters)
		fi += "[F:type]"
	// pixel_x and pixel_y also decide which of two sprites with one layer is on top, pixel_w and pixel_z do not
	wd_buf += jointext(list("A", id, ic, "[I.icon_state]", I.dir, wd_fixed_dir(I) ? 1 : 0, I.pixel_x + I.pixel_w, I.pixel_y + I.pixel_z, I.color ? json_encode(I.color) : "", I.alpha, I.layer, I.plane, I.blend_mode, tr, I.appearance_flags, ov, un, I.pixel_x, I.pixel_y, I.render_target, I.render_source, jointext(fi, ",")), "\t")
	if(I.maptext)
		wd_count["maptext"]++
	return id

/// Things that an atom shows as a part of itself: ",look:vis_flags" for each of them.
/proc/wd_vis(list/shown)
	. = ""
	for(var/atom/movable/V in shown)
		if(V.invisibility <= SEE_INVISIBLE_LIVING)
			. += ",[wd_app(V.appearance)]:[V.vis_flags]"
			wd_count["vis_contents"]++

/// What walking over the tile needs: 8 dense, 16 opaque, 32 only one side is dense, 64 nobody falls here. The dir goes to bits 8-11.
/proc/wd_walk(atom/A)
	. = 0
	if(A.density)
		. |= 8
	if(A.opacity)
		. |= 16
	if(A.atom_flags & ATOM_FLAG_CHECKS_BORDER)
		. |= 32
	if(isobj(A))
		var/obj/O = A
		if(O.obj_flags & OBJ_FLAG_NOFALL)
			. |= 64
	if((. & 32) || istype(A, /obj/structure/stairs))
		. |= A.dir << 8

/// Pipes, cables and other things that the floor hides from the players.
/proc/wd_under_floor(atom/movable/AM)
	return istype(AM, /obj/machinery/atmospherics) || istype(AM, /obj/structure/cable) || istype(AM, /obj/structure/disposalpipe) || istype(AM, /obj/machinery/power/terminal)

/proc/wd_light(atom/movable/lighting_overlay/O)
	return "[O.icon_state]:[O.color ? json_encode(O.color) : ""]"

/// Lamps, light switches, the shade of the deck below and the copies of all these on the decks above.
/proc/wd_is_lamp(atom/movable/AM)
	while(istype(AM, /atom/movable/openspace/mimic))
		var/atom/movable/openspace/mimic/OO = AM
		AM = OO.associated_atom
	return istype(AM, /obj/machinery/light) || istype(AM, /obj/machinery/light_switch) || istype(AM, /atom/movable/openspace/multiplier)

/// Turns on every lamp that is not broken on the map, with power or without.
/proc/wd_turn_on()
	. = 0
	for(var/atom/movable/AM as anything in wd_lamps)
		if(istype(AM, /obj/machinery/light_switch))
			var/obj/machinery/light_switch/S = AM
			S.on = 1
			if(S.connected_area)
				S.connected_area.lightswitch = 1
			S.update_icon()
		else if(istype(AM, /obj/machinery/light))
			var/obj/machinery/light/L = AM
			if(L.get_status() != LIGHT_OK || (L.on && !L.current_mode))
				continue
			L.on = TRUE
			L.current_mode = null
			L.update_icon(FALSE)
			.++

/// Draws all pipes and the machines on them again, now whole and with their connections.
/proc/wd_take_floor_off()
	wd_bare = TRUE
	for(var/obj/machinery/atmospherics/A in wd_pipes)
		A.update_icon()
		A.update_underlays()

/// Types of the pipes that a machine or a meter is joined to. A machine that touches only other machines has the pipes of those.
/proc/wd_joined(obj/machinery/M, list/seen = list())
	. = list()
	seen[M] = TRUE
	var/list/nodes = list()
	if(istype(M, /obj/machinery/meter))
		var/obj/machinery/meter/meter = M
		nodes += meter.target
	else if(istype(M, /obj/machinery/atmospherics/omni))
		var/obj/machinery/atmospherics/omni/omni = M
		for(var/datum/omni_port/P in omni.ports)
			nodes += P.node
	else
		for(var/name in list("node", "node1", "node2", "node3"))
			if(name in M.vars)
				nodes += M.vars[name]
	for(var/obj/machinery/atmospherics/pipe/P in nodes)
		. |= P.type
	if(!length(.))
		for(var/obj/machinery/atmospherics/N in nodes)
			if(!seen[N])
				. |= wd_joined(N, seen)

/// Whether a door opens or closes now. For this second the game plays an animation over the door, and the door under it has the sign of a missing picture.
/proc/wd_doors_move()
	for(var/obj/machinery/door/D in world)
		if(D.loc && D.operating == DOOR_OPERATING_YES)
			return TRUE
	return FALSE

/datum/unit_test/webdump
	name = "WEBDUMP"
	async = TRUE
	disabled = FALSE
	var/ready_at
	/// When the light of the turned on lamps may be ready.
	var/lit_at
	/// What the first part of the dump has, for the log.
	var/summary
	/// The crew member who walks over the site.
	var/mob/living/carbon/human/walker

/datum/unit_test/webdump/start_test()
	// APCs start to charge about 50 seconds after the start, until then their lights are red.
	ready_at = world.time + 60 SECONDS
	if(!text2num(world.params["run"]))
		walker = new /mob/living/carbon/human/dummy/mannequin
		var/singleton/hierarchy/outfit/outfit = outfit_by_type(text2path("/singleton/hierarchy/outfit/job/sierra/crew/exploration/explorer"))
		outfit?.equip(walker, "", "", OUTFIT_ADJUSTMENT_ALL_SKIPS)
	return 1

/datum/unit_test/webdump/check_result()
	if(world.time < ready_at)
		return 0
	if(!lit_at)
		if(world.time < ready_at + 30 SECONDS && wd_doors_move())
			return 0
		log_unit_test("WEBDUMP waited [(world.time - ready_at) / 10] s for the doors")
		write_all()
		if(world.params["lamps"] != "0")
			log_unit_test("WEBDUMP lamps turned on: [wd_turn_on()]")
			if(!world.params["client"])		// a client must see the pipes as they are in the game
				wd_take_floor_off()
			lit_at = world.time + 5 SECONDS
			return 0
	else
		// the light, then its copies on the decks above
		var/busy = length(SSlighting.light_queue) + length(SSlighting.corner_queue) + length(SSlighting.overlay_queue) + length(SSzcopy.queued_turfs) + length(SSzcopy.queued_overlays)
		if(world.time < lit_at || (busy && world.time < lit_at + 45 SECONDS))
			return 0
		write_lit()
	log_unit_test("WEBDUMP not drawn: [json_encode(wd_count)]")
	log_unit_test("WEBDUMP [summary]")
	pass("done")
	return 1

/// The second part: rows L (light of a tile), N (new look of a thing that is already in the dump) and W (its look without the floor and the pipes it is joined to).
/datum/unit_test/webdump/proc/write_lit()
	var/lights = 0
	var/dark = 0
	wd_part = "n"
	wd_seen.Cut()
	wd_icons.Cut()
	for(var/atom/movable/lighting_overlay/O as anything in wd_lights)
		var/light = wd_light(O)
		if(!O.loc || light == wd_lights[O])
			continue
		wd_buf += jointext(list("L", O.x, O.y, O.z, light), "\t")
		lights++
	wd_flush()
	for(var/atom/movable/AM as anything in wd_lamps)
		if(!AM.loc)
			continue
		wd_buf += "N\t[wd_lamps[AM]]\t[wd_app(AM.appearance)]\t[copytext(wd_vis(AM.vis_contents), 2)]"
		if(length(wd_buf) > 5000)
			wd_flush()
		var/obj/machinery/light/L = AM
		if(istype(L) && !L.on && L.lightbulb && !L.spawn_broken)
			dark++
	wd_flush()
	for(var/obj/machinery/M as anything in wd_bare ? wd_pipes : list())
		if(!M.loc)
			continue
		var/list/joined = list()
		if(!istype(M, /obj/machinery/atmospherics/pipe))
			for(var/type in wd_joined(M))
				joined += wd_index(type)
		wd_buf += "W\t[wd_pipes[M]]\t[wd_app(M.appearance)]\t[copytext(wd_vis(M.vis_contents), 2)]\t[jointext(joined, ",")]"
		if(length(wd_buf) > 5000)
			wd_flush()
	wd_flush()
	log_unit_test("WEBDUMP lit: [lights] tiles changed, [length(wd_lamps)] things, [length(wd_pipes)] pipes and machines, [dark] lamps are off and not because of the map, waited [(world.time - lit_at) / 10 + 5] s")

/datum/unit_test/webdump/proc/write_all()
	wd_probe = new
	var/started = world.timeofday
	var/tiles = 0
	var/atoms = 0
	var/hidden = 0
	var/station = !text2num(world.params["run"])
	for(var/z = (station ? 2 : wd_station_maxz + 1) to (station ? 5 : world.maxz))
		for(var/x = 1 to world.maxx)
			for(var/y = 1 to world.maxy)
				var/turf/T = locate(x, y, z)
				if(istype(T, /turf/space) && !length(T.contents))
					continue
				var/light = "none"
				if(T.lighting_overlay)
					light = wd_light(T.lighting_overlay)
					wd_lights[T.lighting_overlay] = light
				var/list/parts = list()
				parts += "[T.invisibility > SEE_INVISIBLE_LIVING ? 0 : wd_app(T.appearance)],[wd_index(T.type)],[wd_index(T.name)],[wd_walk(T)][wd_vis(T.vis_contents)]"
				for(var/atom/movable/AM as anything in T.contents)
					if(istype(AM, /atom/movable/lighting_overlay))
						continue
					var/flags = wd_walk(AM)
					if(AM.loc != T)		// a wide object is in the contents of every tile it covers, but it is drawn once
						parts += "0,[wd_index(AM.type)],[wd_index(AM.name)],[flags | 128]"
						continue
					if(AM.particles)
						wd_count["particles"]++
					if(AM.invisibility > SEE_INVISIBLE_LIVING)
						if(!wd_under_floor(AM))
							continue
						flags |= 1
						hidden++
					var/atom/source = AM
					if(istype(AM, /atom/movable/openspace/mimic))
						var/atom/movable/openspace/mimic/OO = AM
						source = OO.associated_atom || AM
						flags |= 2
					if(wd_is_lamp(AM))
						wd_lamps[AM] = "[x]\t[y]\t[z]\t[length(parts)]"
					if(istype(AM, /obj/machinery/atmospherics) || istype(AM, /obj/machinery/meter))
						wd_pipes[AM] = "[x]\t[y]\t[z]\t[length(parts)]"
					parts += "[wd_app(AM.appearance)],[wd_index(source.type)],[wd_index(source.name)],[flags][wd_vis(AM.vis_contents)]"
				tiles++
				atoms += length(parts)
				wd_buf += jointext(list("T", x, y, z, wd_index(T.loc.name), light, jointext(parts, ";")), "\t")
			wd_flush()
		// the space behind the level and whether it is connected to the level above
		wd_buf += jointext(list("K", z, wd_app(SSskybox.get_skybox(z)), HasAbove(z) ? 1 : 0), "\t")
		wd_flush()
	if(walker)
		walker.update_icons()
		wd_buf += "P\t[wd_app(walker.appearance)]"
		wd_flush()
	summary = "tiles=[tiles] atoms=[atoms] hidden=[hidden] appearances=[length(wd_seen)] generated_icons=[length(wd_icons)] z=[world.maxz] took=[(world.timeofday - started) / 10]s"
