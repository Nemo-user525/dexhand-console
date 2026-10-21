#include "dexhand_device.h"
#define JSMN_STRICT
#define JSMN_STATIC
#include "vendor/jsmn.h"
#include <stdio.h>
#include <string.h>
#include <limits.h>

typedef struct { const char *s; jsmntok_t t[128]; int count; } json_t;
static bool equal(const json_t *j, int i, const char *s) {
  return i >= 0 && i < j->count && j->t[i].end-j->t[i].start == (int)strlen(s) &&
    memcmp(j->s+j->t[i].start,s,strlen(s)) == 0;
}
static int skip(const json_t *j, int i) {
  int end = j->t[i].end;
  for (++i; i < j->count && j->t[i].start < end; ++i) {}
  return i;
}
static int field(const json_t *j, const char *name) {
  int found = -1;
  for (int i=1; i<j->count;) {
    if(j->t[i].type != JSMN_STRING || i+1 >= j->count) return -2;
    if(equal(j,i,name)) { if(found >= 0) return -2; found=i+1; }
    i=skip(j,i+1);
  }
  return found;
}
static bool number(const json_t *j, int i, uint32_t max, uint32_t *out) {
  if(i < 0 || i >= j->count || j->t[i].type != JSMN_PRIMITIVE) return false;
  int start=j->t[i].start, end=j->t[i].end;
  if(start == end || end-start > 10 || (end-start>1 && j->s[start]=='0')) return false;
  uint32_t n=0;
  for(int k=start;k<end;k++) { unsigned char c=(unsigned char)j->s[k]; if(c<'0'||c>'9')return false;uint32_t v=c-'0';if(n>max/10U || (n==max/10U && v>max%10U))return false;n=n*10U+v; }
  *out=n; return true;
}
static void send(dh_device_t *d,const char *s){ d->cb.tx(d->cb.user,s,strlen(s)); }
static void error(dh_device_t *d,uint32_t seq,const char *message){ char out[160];snprintf(out,sizeof(out),"{\"type\":\"error\",\"seq\":%lu,\"message\":\"%s\"}\n",(unsigned long)seq,message);send(d,out); }
static void reply(dh_device_t *d,const char *type,uint32_t seq){ char out[96];snprintf(out,sizeof(out),"{\"type\":\"%s\",\"seq\":%lu}\n",type,(unsigned long)seq);send(d,out); }
static void halt(dh_device_t *d){ d->armed=false;d->cb.stop(d->cb.user);(void)d->cb.enable(d->cb.user,false); }

/* Validate punctuation as well as jsmn tokens. Depth is bounded before recursion. */
static void ws(const char **p){while(**p==' '||**p=='\r'||**p=='\t')++*p;}
static bool json_value(const char **p,unsigned depth);
static bool json_string(const char **p){
  if(*(*p)++!='"')return false;
  while(**p && **p!='"'){
    unsigned char c=(unsigned char)*(*p)++;if(c<32)return false;
    if(c=='\\'){char e=*(*p)++;if(!e)return false;if(e=='u'){for(int k=0;k<4;k++){char h=*(*p)++;if(!((h>='0'&&h<='9')||(h>='A'&&h<='F')||(h>='a'&&h<='f')))return false;}}else if(!strchr("\"\\/bfnrt",e))return false;}
  }
  if(**p!='"')return false;
  ++*p;
  return true;
}
static bool json_value(const char **p,unsigned depth){
  ws(p);if(depth>5U)return false;
  char c=**p;
  if(c=='"')return json_string(p);
  if(c=='{'||c=='['){bool object=c=='{';char close=object?'}':']';++*p;ws(p);if(**p==close){++*p;return true;}
    for(;;){if(object){if(**p!='"'||!json_string(p))return false;ws(p);if(**p!=':')return false;++*p;}if(!json_value(p,depth+1U))return false;ws(p);if(**p==close){++*p;return true;}if(**p!=',')return false;++*p;ws(p);}}
  if(c>='0'&&c<='9'){if(c=='0')++*p;else while(**p>='0'&&**p<='9')++*p;return true;}
  if(strncmp(*p,"true",4)==0){*p+=4;return true;}if(strncmp(*p,"false",5)==0){*p+=5;return true;}if(strncmp(*p,"null",4)==0){*p+=4;return true;}
  return false; /* This protocol deliberately allows only non-negative integers. */
}
static void process(dh_device_t *d,uint32_t now){
  const char *p=d->rx; if(!json_value(&p,0)){error(d,0,"invalid JSON");return;}ws(&p);if(*p){error(d,0,"trailing data");return;}
  json_t j={0};j.s=d->rx;jsmn_parser parser;jsmn_init(&parser);j.count=jsmn_parse(&parser,j.s,strlen(j.s),j.t,128);
  if(j.count<1||j.t[0].type!=JSMN_OBJECT){error(d,0,"object required");return;}
  uint32_t seq=0;if(!number(&j,field(&j,"seq"),INT32_MAX,&seq)||seq==0){error(d,0,"valid seq required");return;}
  const char *keys[]={"type","seq","protocol","version","enabled","values","duration"};
  for(size_t k=0;k<sizeof(keys)/sizeof(keys[0]);k++)if(field(&j,keys[k])==-2){error(d,seq,"duplicate field");return;}
  int type=field(&j,"type");if(type<0||j.t[type].type!=JSMN_STRING){error(d,seq,"type required");return;}
  if(equal(&j,type,"stop")){halt(d);reply(d,"stopped",seq);return;}
  if(equal(&j,type,"hello")){
    uint32_t version=0;halt(d);d->handshake=false;
    int protocol=field(&j,"protocol");if(protocol<0||j.t[protocol].type!=JSMN_STRING||!equal(&j,protocol,"dexhand")||!number(&j,field(&j,"version"),1,&version)||version!=1){error(d,seq,"unsupported protocol");return;}
    d->handshake=true;d->last_alive=now;
    char out[180];snprintf(out,sizeof(out),"{\"type\":\"hello\",\"seq\":%lu,\"protocol\":\"dexhand\",\"version\":1,\"device\":\"DEXHAND CDC\",\"channels\":%u}\n",(unsigned long)seq,d->channels);send(d,out);return;
  }
  if(!d->handshake){error(d,seq,"handshake required");return;}
  if(equal(&j,type,"ping")){d->last_alive=now;reply(d,"pong",seq);return;}
  if(equal(&j,type,"arm")){
    int enabled=field(&j,"enabled");if(enabled<0||j.t[enabled].type!=JSMN_PRIMITIVE||(!equal(&j,enabled,"true")&&!equal(&j,enabled,"false"))){error(d,seq,"enabled must be boolean");return;}
    bool on=equal(&j,enabled,"true");if(!on)halt(d);else if(!d->cb.enable(d->cb.user,true)){halt(d);error(d,seq,"driver refused enable");return;}
    d->armed=on;d->last_alive=now;char out[100];snprintf(out,sizeof(out),"{\"type\":\"armed\",\"seq\":%lu,\"enabled\":%s}\n",(unsigned long)seq,on?"true":"false");send(d,out);return;
  }
  if(equal(&j,type,"pose")){
    if(!d->armed){error(d,seq,"output disabled");return;}
    uint32_t duration=0;int values=field(&j,"values");
    if(!number(&j,field(&j,"duration"),30000,&duration)||duration<80||values<0||j.t[values].type!=JSMN_ARRAY||j.t[values].size<1||j.t[values].size>d->channels){error(d,seq,"invalid pose or duration");return;}
    dh_value_t target[DH_MAX_CHANNELS];size_t count=0;
    for(int i=values+1;i<j.count&&j.t[i].start<j.t[values].end;i=skip(&j,i)){
      uint32_t id=0,pos=0;if(count>=DH_MAX_CHANNELS||j.t[i].type!=JSMN_ARRAY||j.t[i].size!=2||i+2>=j.count||!number(&j,i+1,253,&id)||!number(&j,i+2,1000,&pos)){error(d,seq,"invalid servo value");return;}
      for(size_t k=0;k<count;k++)if(target[k].id==id){error(d,seq,"duplicate servo ID");return;}
      target[count].id=(uint8_t)id;target[count++].position=(uint16_t)pos;
    }
    if(!d->cb.move(d->cb.user,target,count,duration)){halt(d);error(d,seq,"driver refused pose");return;}
    d->last_alive=now;reply(d,"ack",seq);return;
  }
  error(d,seq,"unknown command");
}
bool dh_init(dh_device_t *d,uint8_t channels,const dh_callbacks_t *cb){
  if(!d||!cb||!cb->tx||!cb->move||!cb->enable||!cb->stop||channels<1||channels>DH_MAX_CHANNELS)return false;
  memset(d,0,sizeof(*d));d->cb=*cb;d->channels=channels;halt(d);return true;
}
void dh_feed(dh_device_t *d,const uint8_t *bytes,size_t size,uint32_t now){
  if(!d||!bytes)return;
  for(size_t i=0;i<size;i++){
    unsigned char c=bytes[i];
    if(c=='\n'){if(d->dropping)error(d,0,"line overflow or invalid byte");else if(d->used){d->rx[d->used]='\0';process(d,now);}d->used=0;d->dropping=false;}
    else if(!d->dropping){if(c==0||d->used>=DH_RX_SIZE-1){d->dropping=true;d->used=0;}else d->rx[d->used++]=(char)c;}
  }
}
void dh_tick(dh_device_t *d,uint32_t now){if(d&&d->armed&&(uint32_t)(now-d->last_alive)>DH_WATCHDOG_MS){halt(d);send(d,"{\"type\":\"stopped\",\"seq\":0,\"reason\":\"watchdog\"}\n");}}
void dh_disconnect(dh_device_t *d){if(!d)return;halt(d);d->handshake=false;d->used=0;d->dropping=false;}
void dh_publish_state(dh_device_t *d,const dh_value_t *values,size_t count){
  if(!d||!d->handshake||!values||count>DH_MAX_CHANNELS)return;
  char out[512];size_t offset=(size_t)snprintf(out,sizeof(out),"{\"type\":\"state\",\"armed\":%s,\"values\":[",d->armed?"true":"false");
  for(size_t i=0;i<count;i++){if(values[i].position>1000||values[i].id>253)return;int n=snprintf(out+offset,sizeof(out)-offset,"%s[%u,%u]",i?",":"",values[i].id,values[i].position);if(n<0||(size_t)n>=sizeof(out)-offset)return;offset+=(size_t)n;}
  if(offset+4U>=sizeof(out))return;
  memcpy(out+offset,"]}\n",4);
  send(d,out);
}
