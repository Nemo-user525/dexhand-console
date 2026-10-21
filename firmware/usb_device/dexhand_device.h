#ifndef DEXHAND_DEVICE_H
#define DEXHAND_DEVICE_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define DH_MAX_CHANNELS 24
#define DH_RX_SIZE 1536
#define DH_WATCHDOG_MS 1200U

typedef struct { uint8_t id; uint16_t position; } dh_value_t;
typedef struct {
  /* tx must copy the bytes before returning (buffer lifetime ends on return). */
  void (*tx)(void *user, const char *data, size_t size);
  /* Return true only after all IDs/limits are validated and the move is accepted atomically. */
  bool (*move)(void *user, const dh_value_t *values, size_t count, uint32_t duration_ms);
  /* Enabling MUST NOT move servos to an old target. */
  bool (*enable)(void *user, bool enabled);
  /* Cancel in-flight motion and put the mechanism in its board-defined stopped state. */
  void (*stop)(void *user);
  void *user;
} dh_callbacks_t;

typedef struct {
  dh_callbacks_t cb;
  char rx[DH_RX_SIZE];
  size_t used;
  uint32_t last_alive;
  uint8_t channels;
  bool dropping, handshake, armed;
} dh_device_t;

/* All functions run in one foreground/task context, never concurrently or from a USB ISR. */
bool dh_init(dh_device_t *d, uint8_t channels, const dh_callbacks_t *callbacks);
void dh_feed(dh_device_t *d, const uint8_t *bytes, size_t size, uint32_t now_ms);
void dh_tick(dh_device_t *d, uint32_t now_ms);
void dh_disconnect(dh_device_t *d);
/* Call only with measured positions. Do not report command targets as sensor readings. */
void dh_publish_state(dh_device_t *d, const dh_value_t *measured, size_t count);
#endif
