# Snow on the roofs

In winter `src/render/seasonCoat.ts` lays snow over the pictures as they are drawn: on the lit side
of a tree's leaves, on the upper rim of a stone, on a roof. What is a roof it cannot tell from a
colour alone, so the sheet of buildings has a grey picture beside it, a quarter of its size, white
where snow lies: `public/assets/structures-snow.png`.

`roof_snow.py` makes it. It takes large patches of slate and sheet iron for roofs, and has a short
list (`OWN`) of the buildings with another kind of roof or none. It needs numpy, Pillow and scipy.

```text
python3 -I roof_snow.py public/assets/structures
```

Run it again whenever `public/assets/structures.png` changes; a test compares the two. Look at a new
building in winter then, and give it a line in `OWN` if its roof stays bare. The small things of the
yards and the squares have no mask: they carry snow on their upper rim.
