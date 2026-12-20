# fix: stop `uniqueTags` returning an extra undefined

The loop ran one step past the end of the array, so `uniqueTags` returned `undefined` as its last
tag. It now stops at the end. A test covers the empty and repeated cases.
