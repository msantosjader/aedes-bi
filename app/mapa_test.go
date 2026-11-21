package main

import "testing"

func TestMapaBBox(t *testing.T) {
	got, err := mapaBBox("-36.1,-8.7,-34.8,-7.2")
	if err != nil {
		t.Fatal(err)
	}
	want := "POLYGON((-36.100000 -8.700000,-34.800000 -8.700000,-34.800000 -7.200000,-36.100000 -7.200000,-36.100000 -8.700000))"
	if got != want {
		t.Fatalf("mapaBBox() = %q; want %q", got, want)
	}
}

func TestMapaBBoxRejectsInvalidBounds(t *testing.T) {
	if got, err := mapaBBox(""); err != nil || got != "" {
		t.Fatalf("empty bounds = %q, %v; want empty string and nil error", got, err)
	}
	for _, input := range []string{
		"-36,-8,-35",
		"-35,-8,-36,-7",
		"-36,-91,-35,-7",
		"NaN,-8,-35,-7",
	} {
		if _, err := mapaBBox(input); err == nil {
			t.Errorf("mapaBBox(%q) accepted invalid bounds", input)
		}
	}
}
