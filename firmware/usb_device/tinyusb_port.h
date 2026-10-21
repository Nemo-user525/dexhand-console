#ifndef DEXHAND_TINYUSB_PORT_H
#define DEXHAND_TINYUSB_PORT_H
#include "dexhand_device.h"
/* The board provides the move/enable/stop callbacks. The adapter owns TX. */
bool dexhand_tinyusb_init(uint8_t channels, const dh_callbacks_t *board);
/* Run alongside tud_task() in the SAME task, every 10–20 ms, without blocking. */
void dexhand_tinyusb_task(uint32_t now_ms);
void dexhand_tinyusb_disconnected(void);
void dexhand_tinyusb_feedback(const dh_value_t *measured, size_t count);
#endif
