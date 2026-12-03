#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);
void setup() { strip.begin(); }
void loop() { strip.setPixelColor(0, strip.Color(255, 0, 0)); strip.show(); delay(100); }
