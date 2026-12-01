# blink

Dedicated Proxy for Blink Monitoring System.  
Thanks to the unofficial [BlinkMonitorProtocol](https://github.com/MattTW/BlinkMonitorProtocol)-documentation.  
  
Features `LOGIN`, `VERIFY`, `LOGOUT`, `GET_INDEX` (`GET_HOMESCREEN` and `GET_VIDEO_EVENTS`), `UPDATE_CAM`, `CAPTURE_VIDEO`, `GET_IMAGE`, `GET_MEDIA`, `GET_MEDIA_THUMBNAIL`  
  
  
## Start with
```
npm install
node index.js
```
enter your credentials on the command line or
```
open http://localhost:3000
```
and let Javascript guide you through the process.
  
## ...and see this
Exemplary index.html user interface shows the latest cam-image and six latest videos.  
Adapted for mobile devices and flavoured with some garden colours and chicken.  

![](/public/screenshot.jpg)

Cloud videos are retrieved from Blink's v4 media API for the last 24 hours.
Video event IDs are opaque strings and differ from the former v1 IDs. Media and
thumbnail URLs are available through this proxy while the event is cached.
For large pagination keys, Node.js 21 or later is required.
