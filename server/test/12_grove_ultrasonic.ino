#include <Ultrasonic.h>
Ultrasonic u(7);
void setup() { Serial.begin(9600); }
void loop() { Serial.println(u.MeasureInCentimeters()); delay(200); }
