// Finish: the view on the hub at a middling zoom, the clock at 1x, the save as text.
const p = tileToWorld(113, 104);
g.camera.zoomIndex = 2; g.camera.zoom = g.camera.targetZoom; g.camera.centerOn(p.x, p.y);
g.clock.setSpeed(1);
const text = g.exportSave();
g.clock.setSpeed(0);
return text;
