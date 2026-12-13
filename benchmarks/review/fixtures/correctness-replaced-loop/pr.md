# Check inherited render loops

The analyzer reports a component when its effective render method contains a loop.
It now checks components that inherit their render method. The dashboard scan includes
both the detailed and compact views.
