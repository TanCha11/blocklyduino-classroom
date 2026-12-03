// Libraries that come with the Arduino AVR boards package.
#include <Wire.h>
#include <SPI.h>
#include <EEPROM.h>
#include <SoftwareSerial.h>
SoftwareSerial soft(10, 11);
void setup() { Wire.begin(); SPI.begin(); EEPROM.write(0, 1); soft.begin(9600); }
void loop() { soft.println(EEPROM.read(0)); delay(100); }
