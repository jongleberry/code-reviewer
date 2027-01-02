# test: check the mean of a million readings

The test averaged 10 readings, and a day holds about a million. It now averages a million, where the rounding of each addition adds up to an error of 1.3e-12, just over the 5e-13 that 12 digits allow. The test asks for 11 digits, which allow 5e-12. The readings themselves have 3.
