#include <DHT.h>
DHT dht(2, DHT11);
void setup() { Serial.begin(9600); dht.begin(); }
void loop() { Serial.println(dht.readTemperature()); delay(2000); }
