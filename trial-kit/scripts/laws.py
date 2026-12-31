f='docs/laws.md'
s=open(f).read()
def rep(start,end,new):
    global s
    a=s.index(start); b=s.index(end,a); s=s[:a]+new+s[b:]
rep('  memory): a body needs energy to burn','- **Prey and the kill**','''  memory): a body needs energy to burn and store, and body matter to build with, both counted in J as burning them frees
  it, and its gut takes up no more than G J of all it digests in a day, used or not (`Body::intake`; Kirkwood 1983).
  What it takes counts only as far as it can use it: body matter fills the need for matter first and counts for energy
  over it; fuel and split walls count for energy alone. A day has up to two diets, the diet above, by all the energy, and
  a diet ranked by body matter alone (the same zero-one rule, a layer's matter for its energy, a layer with none not
  taken), and their times are solved as one (`Use::day`). With E the need of energy and B of matter: the first diet alone
  where it meets both (`Use::filled_in`); else the two times that meet both exactly, nothing wasted, where the working
  time and G allow them; else the energy need first, then the most matter that time and G allow, past the energy need
  where the diets are that poor in matter. Where the first diet finds nothing and energy is lacking, the time left goes on
  it, searching. The fall of the layers, the searching, the walls and the time out are the sums of the two; the share of
  the walls the gut splits is one for the whole day.
''')
rep('- **Satiety** (`satiety::usable`','- **Heat**: held above','''- **Satiety** (`satiety::usable`, `take::scheme`; chemostatic regulation: Conrad 1964; Mertens 1987; Illius and Gordon
  1991): a member digests no more in a day than its body can use and its gut takes up (`Use`, over the month). Its need
  of body matter is what the tissue it can build at the most holds (`grow::tissue`: a young member its cap of growth less
  the share it holds back near its adult size, an adult the share of its cap that bears newborns). Its need of energy is
  the rest: what it burns at full work (`Body::heat`: its rest, its walk over its working time and the heat of its coat),
  what building that tissue costs beyond its matter (the work, `c_copy`, and of an unborn its burning before birth) and
  the room left in its store under `store_most`. The heat of digesting, `feeding_heat`, is on top of both. The most its
  gut takes up, G = `Rates::intake` × `c_intake` m^`intake_exp` a day (the most mammals and birds are seen to digest:
  Kirkwood 1983), runs as its field rate does, at its tissue's burning (`fauna::tissue`) and its pace of work, so a cold
  body's gut takes up less. An eater filled before its day ends eats and searches only that share of it. So the other
  eaters of a layer find what one leaves, a layer is taken only as far as it is eaten, and prey is killed only for what is
  eaten: a taker with a full store takes what it burns and builds, not what it meets (Holling 1959's satiation, a predator
  that stops when full).
''')
s=s.replace('they burn the share `situated_field` of the field line, store','they burn the share `situated_field` of the field line, their gut takes up the share `situated_intake` of the\nintake line (2.5 times the resting rate: Thurber et al. 2019), they store') if 'they burn the share `situated_field` of the field line, store' in s else s
rep("- **A day's outings**",'- **Plan** (`body::reach`','''- **A day's outings** (`outing::day`). A day is one or two trips, each from where the record lives. The first goes to the
  best trip on the diet by all the energy, e its fuel and body matter, its time to fill that of `Use::filled_in`: it ends
  when the need of energy is filled, or both are, or the gut is full, or the day is over (`busy` of it, as a taker's: the
  most a body works, since it must sleep). Where that leaves body matter lacking, each cell, the first's own among them,
  is weighed for the diet by body matter beside it: the two times are those of `Use::day` with the walks taken from the
  working time (in its own cell one trip with both diets; where no time is left for the first, one trip to the second
  alone). A second place is taken only for more than its walk costs. Of two such days the better fills more of the need
  of energy, then more of the need of matter, then brings more that can be used, over the walks' work, an hour away (of
  cells alike, the lower). The ways of a cell and what a kind finds in a cell are found when first asked in the month and
  kept for all records (`body::tables`).
''')
s=s.replace("in the parts and the outing before (of two cells alike, the lower)","in the parts before (of two cells alike, the lower)").replace("each part goes to the best outings of a day","each part goes to the best day")
rep('- **One pass in a cell.**','- **Month** (`body::month_of`','''- **One pass in a cell.** The records that come to a cell are further eaters of its takers' scheme, after the groups: one
  for each record that goes there, its adults by the share of the parts, the working time the plan has for it (what the
  walks and the day's other outing leave) and, as what a member can use (`Use`), what the plan sets out to get there: all
  of the needs and of what the gut takes up for a day of one outing; for a day of two, what the plan has each fill, and of
  what it leaves unfilled each one's share by its time at work (`Day::sets_out`), so that over its cells a member digests
  no more than its gut takes up. They take their bite and their kills as the groups do, and what they took leaves with
  them. Records are nobody's prey.
''')
s=s.replace("what the outings of a day from the cell bring that can be used, over their walks' work, of","what a day from the cell brings that can be used, over its walks' work, of")
s=s.replace('(`body::trips`; central place foraging','(`outing::trip`; central place foraging')
open(f,'w').write(s)
