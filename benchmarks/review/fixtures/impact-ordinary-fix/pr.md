# fix: accept a comma after the last tag

`parseTags('red, green,')` threw `Empty tag`. People paste lists that end with a comma, so it now returns `['red', 'green']`. An empty tag inside the list still throws, and every list that worked before gives the same result.
