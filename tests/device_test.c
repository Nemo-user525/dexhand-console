#include "../firmware/usb_device/dexhand_device.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
static char response[4096];static int moves,stops;static bool enabled;static dh_device_t dev;static uint32_t now;
static void tx(void *u,const char *data,size_t n){(void)u;assert(n<sizeof(response));memcpy(response,data,n);response[n]=0;}
static bool move(void *u,const dh_value_t *v,size_t n,uint32_t ms){(void)u;assert(ms>=80);for(size_t i=0;i<n;i++)if(v[i].id>6)return false;moves++;return true;}
static bool enable(void *u,bool on){(void)u;enabled=on;return true;}
static void stop(void *u){(void)u;stops++;}
static void feed(const char *s){dh_feed(&dev,(const uint8_t*)s,strlen(s),now);}
static void hello(void){feed("{\"type\":\"hello\",\"protocol\":\"dexhand\",\"version\":1,\"seq\":1}\n");assert(dev.handshake);assert(strstr(response,"\"channels\":6"));}
static void arm(void){feed("{\"type\":\"arm\",\"enabled\":true,\"seq\":2}\n");assert(dev.armed&&enabled);}
int main(void){
  dh_callbacks_t cb={tx,move,enable,stop,0};assert(!dh_init(&dev,25,&cb));assert(dh_init(&dev,6,&cb));assert(!dev.armed&&!enabled);
  feed("{\"type\":\"pose\",\"values\":[[1,500]],\"duration\":800,\"seq\":1}\n");assert(moves==0&&strstr(response,"handshake required"));
  const char *h="{\"type\":\"hello\",\"protocol\":\"dexhand\",\"version\":1,\"seq\":1}\n";for(size_t i=0;i<strlen(h);i++)dh_feed(&dev,(const uint8_t*)&h[i],1,now);assert(dev.handshake);
  feed("{\"type\":\"pose\",\"values\":[[1,500]],\"duration\":800,\"seq\":3}\n");assert(moves==0&&strstr(response,"output disabled"));arm();
  feed("{\"type\":\"pose\",\"values\":[[1,500],[2,1000]],\"duration\":800,\"seq\":3}\n");assert(moves==1&&strstr(response,"ack"));
  const char *bad[]={
    "{\"type\":\"pose\",\"values\":[[1,1001]],\"duration\":800,\"seq\":4}\n",
    "{\"type\":\"pose\",\"values\":[[1,1],[1,2]],\"duration\":800,\"seq\":4}\n",
    "{\"type\":\"pose\",\"values\":[[1,-1]],\"duration\":800,\"seq\":4}\n",
    "{\"type\":\"pose\",\"values\":[[1,5]],\"duration\":10,\"seq\":4}\n",
    "{\"type\":\"pose\",\"values\":[[1,5]],\"duration\":800,\"seq\":42949672960}\n",
    "{\"type\":\"pose\",\"type\":\"pose\",\"values\":[[1,5]],\"duration\":800,\"seq\":4}\n",
    "{\"type\":\"pose\" \"values\":[[1,5]],\"duration\":800,\"seq\":4}\n",
    "{\"type\":\"pose\",\"values\":[[1,5,6]],\"duration\":800,\"seq\":4}\n",
    "{\"type\":\"pose\",\"values\":[[1,1.5]],\"duration\":800,\"seq\":4}\n",
    "{\"type\":\"pose\",\"values\":[],\"duration\":800,\"seq\":4}\n",
    "{\"type\":\"pose\",\"values\":[[1,5]],\"duration\":800,\"seq\":4,}\n"
  };
  for(size_t i=0;i<sizeof(bad)/sizeof(bad[0]);i++){feed(bad[i]);assert(moves==1);assert(strstr(response,"error"));}
  feed("{\"type\":\"pose\",\"values\":[[7,100]],\"duration\":800,\"seq\":4}\n");assert(!dev.armed&&!enabled&&moves==1);assert(strstr(response,"driver refused pose"));
  arm();int stopped=stops;now=1201;dh_tick(&dev,now);assert(!dev.armed&&!enabled&&stops>stopped);assert(strstr(response,"watchdog"));
  arm();now=1500;feed("{\"type\":\"ping\",\"seq\":8}\n");dh_tick(&dev,2500);assert(dev.armed);dh_tick(&dev,2701);assert(!dev.armed);
  arm();feed("{\"type\":\"stop\",\"seq\":9}\n");assert(!dev.armed&&!enabled&&strstr(response,"stopped"));
  arm();hello();assert(!dev.armed&&!enabled);arm();dh_disconnect(&dev);assert(!dev.armed&&!dev.handshake&&!enabled);
  char overflow[DH_RX_SIZE+80];memset(overflow,'x',sizeof(overflow));dh_feed(&dev,(const uint8_t*)overflow,sizeof(overflow),now);feed("\n");assert(strstr(response,"overflow"));hello();
  dh_value_t measured[]={{1,333},{2,500}};dh_publish_state(&dev,measured,2);assert(strstr(response,"\"values\":[[1,333],[2,500]]"));
  /* Unsigned clock wrap must preserve watchdog behavior. */
  now=UINT32_MAX-500U;arm();dh_tick(&dev,800);assert(!dev.armed);
  puts("USB Device: framing, handshake, arm, bounds, malformed JSON, atomic rejection, stop, watchdog, wrap, disconnect and feedback passed.");return 0;
}
