#include <SerialLCD.h>
#include <SoftwareSerial.h>
SerialLCD slcd(11, 12);
void setup() { slcd.begin(); slcd.print("hello"); }
void loop() {}
