/* CDC I/O based on TinyUSB's MIT-licensed cdc_msc example.
 * Copyright (c) 2019 Ha Thach (tinyusb.org). See upstream/tinyusb/LICENSE.
 * Project-specific bounded TX queue and DEXHAND protocol integration below.
 */
#include "tinyusb_port.h"
#include "tusb.h"
#include <string.h>

#define TX_CAPACITY 2048U
static dh_device_t device;
static char tx_queue[TX_CAPACITY];
static size_t head, tail, used;
static bool was_connected, initialized;

void dexhand_tinyusb_disconnected(void){
  if(initialized)dh_disconnect(&device);
  head=tail=used=0;was_connected=false;
}
static void cdc_tx_copy(void *user,const char *data,size_t length){
  (void)user;
  if(length>TX_CAPACITY-used){dexhand_tinyusb_disconnected();return;}
  for(size_t i=0;i<length;i++){tx_queue[head]=data[i];head=(head+1U)%TX_CAPACITY;}
  used+=length;
}
bool dexhand_tinyusb_init(uint8_t channels,const dh_callbacks_t *board){
  if(!board)return false;
  dh_callbacks_t cb=*board;cb.tx=cdc_tx_copy;
  head=tail=used=0;was_connected=false;
  initialized=dh_init(&device,channels,&cb);return initialized;
}
void dexhand_tinyusb_task(uint32_t now){
  if(!initialized)return;
  bool connected=tud_mounted()&&!tud_suspended()&&tud_cdc_connected();
  if(!connected){if(was_connected)dexhand_tinyusb_disconnected();return;}
  was_connected=true;dh_tick(&device,now);
  /* Budget each pass so serial traffic cannot starve the watchdog. */
  for(unsigned batch=0;batch<8U&&tud_cdc_available();batch++){
    uint8_t data[64];uint32_t n=tud_cdc_read(data,sizeof(data));
    if(!n)break;
    dh_feed(&device,data,n,now);
  }
  if(used){
    size_t contiguous=TX_CAPACITY-tail;if(contiguous>used)contiguous=used;
    uint32_t available=tud_cdc_write_available();if(contiguous>available)contiguous=available;
    if(contiguous){uint32_t n=tud_cdc_write(tx_queue+tail,(uint32_t)contiguous);tail=(tail+n)%TX_CAPACITY;used-=n;}
    tud_cdc_write_flush();
  }
}
void dexhand_tinyusb_feedback(const dh_value_t *v,size_t n){if(initialized)dh_publish_state(&device,v,n);}
