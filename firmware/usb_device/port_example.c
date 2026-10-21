/* Integration sketch only. This file is NOT a complete STM32/ESP32 board project.
 * Include dexhand_device.c in your board build, implement the callbacks below,
 * and call App_USB_Init once after your CDC stack is ready.
 */
#include "dexhand_device.h"
extern void board_cdc_tx_copy(const char *data, size_t length);
extern bool board_servo_move_batch(const dh_value_t *targets,size_t count,uint32_t ms);
extern bool board_servo_enable(bool enabled);
extern void board_servo_stop(void);
static dh_device_t hand;
static void tx(void *user,const char *data,size_t length){(void)user;board_cdc_tx_copy(data,length);}
static bool move(void *user,const dh_value_t *v,size_t n,uint32_t ms){(void)user;return board_servo_move_batch(v,n,ms);}
static bool enable(void *user,bool on){(void)user;return board_servo_enable(on);}
static void stop(void *user){(void)user;board_servo_stop();}
bool App_USB_Init(void){const dh_callbacks_t cb={tx,move,enable,stop,0};return dh_init(&hand,6,&cb);}
/* Drain a loss-detecting ISR-to-task byte queue into this function.
 * On RX queue overflow, call App_USB_Disconnected and require a new handshake.
 */
void App_USB_Receive_In_Main(const uint8_t *data,size_t length,uint32_t now){dh_feed(&hand,data,length,now);}
/* Call every 10–20 ms from your foreground loop/task, including during moves. */
void App_USB_Tick(uint32_t now){dh_tick(&hand,now);}
/* Call on USB reset, deconfigure, suspend, unplug, or CDC DTR close. */
void App_USB_Disconnected(void){dh_disconnect(&hand);}
