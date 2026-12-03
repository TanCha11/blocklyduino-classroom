#include <Stepper.h>
Stepper st(2048, 8, 10, 9, 11);
void setup() { st.setSpeed(10); }
void loop() { st.step(100); }
