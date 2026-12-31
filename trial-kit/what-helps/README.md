# What would help the people: food kept, or knowing more places?

Code: `fc12282bb` with `probe.patch` (also prints per month what the people ate and why they died). Known seeds 1 to 5, 100
years after placing. For finding a direction, not for judging.

- `families`: the laws as they are.
- `store`: a body can hold three times the fuel (1.2 kg per kg living in place of 0.4). An upper bound of food kept that
  never rots and is carried at the cost of its weight.
- `far`: a home may move to any cell within a day's walk, which it knows as it is now, in place of an animal's walk of a month.
  An upper bound of a true memory of places.

`python3 read.py` in a folder with the unpacked `u<variant><seed>.txt` prints `result.txt`: people after 25, 50, 75 and 100
years; deaths by hunger and by age and births a 1,000 people and year; hours of work a day; km walked a month.

- `store`: fewer deaths by hunger on 5 of 5, more people after 75 years on 5 of 5.
- `far`: more deaths by hunger on 5 of 5. All go to the same best place.
- The people have no hungry season. They eat leaves and prey, never seeds. Hunger comes in single months to a family
  whose place holds almost nothing (it digests under a quarter of what it burns).
