module.exports = Blink;
/*
usage:
const Blink = require('./blink.js');
var blink = new Blink('youremail@domain.com','yoursecretpassword','UNIQUE_ID_LIKE_11111111-1111-1111-1111-111111111111');
// https://github.com/RonnyWinkler/homey.blink/blob/d4216c91af21031934f60f60e9b21d0a4e95ebac/lib/blinkApi.js#L330
// https://github.com/fronzbot/blinkpy/commit/816037c62a477a3e8450049e79640f454febe966
*/
const https = require('https');
const crypto = require('crypto');

function Blink(username,password,hardware_id,accepted_age_of_data_in_seconds) {
	this.username=username;
	this.password=password;
	this.hardware_id=hardware_id;
	
	// LOGIN =>
	this.pin=undefined;

	// VERIFY =>
	this.access_token=undefined;
	this.refresh_token=undefined;
	this.token_type=undefined;
	this.refresh_timeout=undefined;

	// GET_ACCOUNT_TIER_TULSA =>
	this.account_id=undefined;
	this.tier=undefined;
	this.tulsa_id=undefined;

	this.accepted_age_of_data_in_seconds=accepted_age_of_data_in_seconds;
	this.client_verification_required=undefined;
	
	this.homescreen={};
	this.videoevents={};
	this.videoevent_media=new Map();
	this.lastupdate=undefined;
	this.cache=new Cache(50);
	this.log=new Logger(150);

	return this;
}

/* ============================================================================================== 
	Step 1: Initial authorization request.
    Args:
        hardware_id: Device hardware ID (UUID)
        code_challenge: PKCE code challenge
    Returns:
        cookie
        bool: true if successful
   ============================================================================================== */
Blink.prototype.oauth_authorize_request = function (callback) {
	this.write_log('=== STEP 1 === oauth_authorize_request');
	const length=128;
	const bytesLength = Math.ceil((length*3)/4);
	this.code_challenge_method='S256';
	this.code_verifier = crypto.randomBytes(bytesLength).toString('base64url');
	this.code_challenge = crypto.createHash('sha256').update(this.code_verifier).digest().toString('base64url');

    let data = {
        "hardware_id": this.hardware_id,
        "code_challenge": this.code_challenge,
        "code_challenge_method": this.code_challenge_method,
        "app_brand": "blink",
        "app_version": "50.1",
        "client_id": "ios",
        "device_brand": "Apple",
        "device_model": "iPhone16,1",
        "device_os_version": "26.1",
        "redirect_uri": "immedia-blink://applinks.blink.com/signin/callback",
        "response_type": "code",
        "scope": "client"
    }
	
	let options={
		'method':'GET',
		'hostname':'api.oauth.blink.com',
		'path':'/oauth/v2/authorize'+this._toQueryString(data),
		'headers':{'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)','Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8','Accept-Language':'en-US,en;q=0.9'},
		'port':'443'
	}
	
	this.request(options,'',false,(r,res)=>{
		this.cookie_array=res.headers['set-cookie'];
		this.cookie=this.cookie_array.reduce((a,c)=>{
			let m=/([^;]*).*/i.exec(c);
			if (m) {
				return a+m[1]+';';
			}
			return a;
		},'');
	  	/*
	  	this.write_log('COOKIE    : '+this.cookie);
	  	this.write_log('CHALLENGE : '+this.code_challenge);
	  	this.write_log('VERIFIER  : '+this.code_verifier);
	  	this.write_log('STATUSCODE: '+res.statusCode);
	  	//this.write_log('HEADERS   : '+JSON.stringify(res.headers));
		//this.write_log('RESPONSE  : '+r);
		this.write_log('CALLBACK  : '+(r?true:false));
		*/
		callback(r?true:false);
	});
}

/* ============================================================================================== 
	Step 2: Get signin page and extract CSRF token.
    Args:
        cookie
    Returns:
        str: CSRF token or None
   ============================================================================================== */
Blink.prototype.oauth_get_signin_page = function (callback) {
	this.write_log('=== STEP 2 === oauth_get_signin_page');
	let options={
		'method':'GET',
		'hostname':'api.oauth.blink.com',
		'path':'/oauth/v2/signin',
		'headers':{'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)','Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8','Accept-Language':'en-US,en;q=0.9','Cookie':this.cookie},
		'port':'443'
	}
	
	this.request(options,'',false,(r,res)=>{
	  	/*
	  	this.write_log('COOKIE    : '+this.cookie);
	  	this.write_log('STATUSCODE: '+res.statusCode);
	  	//this.write_log('HEADERS   : '+JSON.stringify(res.headers));
		//this.write_log('RESPONSE  : '+r);
		*/
		let m=/"csrf-token":"([^"]*)"/i.exec(r);
		if (m) {
			this.csrf_token=m[1];
		}
		/*
		this.write_log('CSFR-TOKEN: '+(m?m[1]:false));
		this.write_log('CALLBACK  : '+(m?m[1]:false));
		*/
		callback(m?m[1]:false);
	});
}

/* ============================================================================================== 
    Step 3: Submit login credentials.
    Args:
        cookie
        email: User email
        password: User password
        csrf_token: CSRF token from signin page
    Returns:
        str: "SUCCESS", "2FA_REQUIRED", or None on failure
	    if response.status == 412:
	        # 2FA required
	        return "2FA_REQUIRED"
	    elif response.status in [301, 302, 303, 307, 308]:
	        # Success without 2FA
	        return "SUCCESS"
   ============================================================================================== */
Blink.prototype.oauth_signin = function (callback) {
	this.write_log('=== STEP 3 === oauth_signin');
	let options={
		'method':'POST',
		'hostname':'api.oauth.blink.com',
		'path':'/oauth/v2/signin',
		'headers':{'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)','Accept':'*/*','Content-Type':'application/x-www-form-urlencoded','Origin':'https://api.oauth.blink.com','Referer':'https://api.oauth.blink.com/oauth/v2/signin','Cookie':this.cookie},
		'port':'443'
	}
	
    let data = {
        "username":this.username,
        "password":this.password,
        "csrf-token":this.csrf_token
    }

	/*
	this.write_log('OPTIONS   : '+JSON.stringify(options));
  	this.write_log('DATA      : '+this._toFormdataString(data));
	*/

	this.request(options,this._toFormdataString(data),false,(r,res)=>{
	  	/*
	  	this.write_log('STATUSCODE: '+res.statusCode);
		this.write_log('RESPONSE  : '+r);
		this.write_log('CALLBACK  : '+res.statusCode);
		*/
		if (res.statusCode==412) {this.client_verification_required=true}
		callback(res.statusCode);
	});
}

/* ============================================================================================== 
    Step 3b: Verify 2FA code.
    Args:
        cookie
        csrf_token: CSRF token
        twofa_code: 2FA code from user
    Returns:
        bool: True if verification successful
   ============================================================================================== */
Blink.prototype.oauth_verify_2fa = function (callback) {
	this.write_log('=== STEP 3b === oauth_verify_2fa');
	let options={
		'method':'POST',
		'hostname':'api.oauth.blink.com',
		'path':'/oauth/v2/2fa/verify',
		'headers':{'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)','Accept':'*/*','Content-Type':'application/x-www-form-urlencoded','Origin':'https://api.oauth.blink.com','Referer':'https://api.oauth.blink.com/oauth/v2/signin','Cookie':this.cookie},
		'port':'443'
	}
	
    let data = {
        "2fa_code": this.pin,
        "csrf-token": this.csrf_token,
        "remember_me": "false"
    }

	/*
	this.write_log('OPTIONS   : '+JSON.stringify(options));
  	this.write_log('DATA      : '+this._toFormdataString(data));
	*/

	this.request(options,this._toFormdataString(data),false,(r,res)=>{
		let success=false;
	  	/*
	  	this.write_log('STATUSCODE: '+res.statusCode);
		*/
		let rj=undefined; try {rj=JSON.parse(r)} catch(e){r=undefined};
		if (rj) {
			/*
			this.write_log('RESPONSE  : '+r);
			this.write_log('RES-STATUS: '+rj.status);
			*/
			success=(rj.status=='auth-completed');
			if (success) {this.client_verification_required=false}
		}
		/*
		this.write_log('CALLBACK  : '+success);
		*/
		callback(success);
	});
}

/* ============================================================================================== 
    Step 4: Get authorization code from authorize endpoint.
    Args:
        cookie
    Returns:
        str: Authorization code or None
   ============================================================================================== */
Blink.prototype.oauth_get_authorization_code = function (callback) {
	this.write_log('=== STEP 4 === oauth_get_authorization_code');
	let options={
		'method':'GET',
		'hostname':'api.oauth.blink.com',
		'path':'/oauth/v2/authorize',
		'headers':{'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)','Accept':'*/*','Referer':'https://api.oauth.blink.com/oauth/v2/signin','Cookie':this.cookie},
		'port':'443'
	}
	
	/*
	this.write_log('OPTIONS   : '+JSON.stringify(options));
	*/

	this.request(options,'',false,(r,res)=>{
	  	/*
	  	this.write_log('STATUSCODE: '+res.statusCode);
	  	this.write_log('HEADERS   : '+JSON.stringify(res.headers));
		*/
		let url = res.headers.location;
        // Extract code from URL: https://blink.com/.../end?code=XXX&state=YYY
        const parsedUrl = new URL(url);
        let code = parsedUrl.searchParams.get("code");
		/*
		this.write_log('CODE      : '+code);
		this.write_log('CALLBACK  : '+code);
		*/
		this.authorization_code=code;
		callback(code);
	});
}

/* ============================================================================================== 
    Step 5: Exchange authorization code for access token.
    Args:
        code: Authorization code
        code_verifier: PKCE code verifier
        hardware_id: Device hardware ID
    Returns:
        dict: Token data or None
   ============================================================================================== */
Blink.prototype.oauth_exchange_code_for_token = function (callback) {
	this.write_log('=== STEP 5 === oauth_exchange_code_for_token');
	let options={
		'method':'POST',
		'hostname':'api.oauth.blink.com',
		'path':'/oauth/token',
		'headers':{'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)','Accept':'*/*','Content-Type':'application/x-www-form-urlencoded'},
		'port':'443'
	}
	
    let data = {
        "app_brand": "blink",
        "client_id": "ios",
        "code": this.authorization_code,
        "code_verifier": this.code_verifier,
        "grant_type": "authorization_code",
        "hardware_id": this.hardware_id,
        "redirect_uri": "immedia-blink://applinks.blink.com/signin/callback",
        "scope": "client"
    }

	/*
	this.write_log('OPTIONS   : '+JSON.stringify(options));
  	this.write_log('DATA      : '+this._toFormdataString(data));
	*/

	this.request(options,this._toFormdataString(data),false,(r,res)=>{
        let token=undefined;
	  	/*
	  	this.write_log('STATUSCODE: '+res.statusCode);
		this.write_log('RESPONSE  : '+r);
		*/
		let rj=undefined; try {rj=JSON.parse(r)} catch(e){r=undefined};
		if (rj) {
			token=r;
			/*
			this.write_log('TOKEN     : '+token);
			*/
			this.access_token=rj.access_token;
			this.refresh_token=rj.refresh_token;
			this.token_type=rj.token_type;
			if (rj.expires_in>0) {
				clearTimeout(this.refresh_timeout);
				this.refresh_timeout=setTimeout(()=>{this.oauth_refresh_token(()=>{})},1000*(rj.expires_in-600));
			}
		}
		/*
		this.write_log('CALLBACK  : '+token);
		*/
		callback(token);
	});
}

/* ============================================================================================== 
    Refresh access token using refresh_token.
    Args:
        refresh_token: Refresh token
        hardware_id: Device hardware ID
    Returns:
        dict: Token data or None
   ============================================================================================== */
Blink.prototype.oauth_refresh_token = function (callback) {
	this.write_log('=== STEP R === oauth_refresh_token');
	let options={
		'method':'POST',
		'hostname':'api.oauth.blink.com',
		'path':'/oauth/token',
		'headers':{'User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)','Accept':'*/*','Content-Type':'application/x-www-form-urlencoded'},
		'port':'443'
	}
	
    let data = {
        "grant_type": "refresh_token",
        "refresh_token": this.refresh_token,
        "client_id": "ios",
        "scope": "client",
        "hardware_id": this.hardware_id
    }

	/*
	this.write_log('OPTIONS   : '+JSON.stringify(options));
  	this.write_log('DATA      : '+this._toFormdataString(data));
	*/

	this.request(options,this._toFormdataString(data),false,(r,res)=>{
        let token=undefined;
	  	/*
	  	this.write_log('STATUSCODE: '+res.statusCode);
		this.write_log('RESPONSE  : '+r);
		*/
		let rj=undefined; try {rj=JSON.parse(r)} catch(e){r=undefined};
		if (rj) {
			token=r;
			/*
			this.write_log('TOKEN     : '+token);
			*/
			this.access_token=rj.access_token;
			this.refresh_token=rj.refresh_token;
			this.token_type=rj.token_type;
			if (rj.expires_in>0) {
				clearTimeout(this.refresh_timeout);
				this.refresh_timeout=setTimeout(()=>{this.oauth_refresh_token(()=>{})},1000*(rj.expires_in-600));
			}
		}
		/*
		this.write_log('CALLBACK  : '+token);
		*/
		callback(token);
	});
}

Blink.prototype.GET_ACCOUNT_TIER_TULSA = function (callback) {
	this.request(this.get_blinkRequestOptions('/api/v1/users/tier_info',undefined,undefined,'rest-prod.immedia-semi.com'),'',false,(r)=>{
		//{"tier":"e003","account_id":114085,"tulsa_id":3864463}
		let rj=undefined; try {rj=JSON.parse(r)} catch(e){r=undefined};
		if (rj&&rj.tier) {
			this.write_log('>OK GET_ACCOUNT_TIER_TULSA. | '+r);
			this.tier=rj.tier;
			this.account_id=rj.account_id;
			this.tulsa_id=rj.tulsa_id;
			callback(r);
		} else {
			this.write_log('>ERROR GET_ACCOUNT_TIER_TULSA FAILED. | '+r);
			callback('{"error":"ERROR GET_ACCOUNT_TIER_TULSA FAILED. | '+r+'"}');
		}
	});
}

/* ============================================================================================== */
/* ============================================================================================== */
/* ============================================================================================== */

Blink.prototype.request = function (options,data,is_binary,callback) {
	//req.setHeader('Cookie', this.cookies);
	this.write_log('REQUEST: '+options.method+': '+options.hostname+options.path); //+' '+JSON.stringify(options.headers)+' '+((options.method=='POST')?data:''));
	let req = https.request(options, res => {
	  //this.write_log('STATUSCODE: '+res.statusCode);
	  //this.write_log('HEADERS   : '+JSON.stringify(res.headers));
	  //this.write_log('SET_COOKIE: '+res.getHeader('set-cookie'));
	  let r='';
	  if (is_binary) {res.setEncoding('binary')};
	  res.on('data', d => {r+=d})
	  res.on('end', function () {callback(r,res)})
	})
	req.on('error', error => {
	  this.write_log('==ERROR== ',error);
	  console.error('==ERROR== ',error);
	  callback();
	})
	req.write(data);
	req.end();
}

Blink.prototype.get_blinkRequestOptions = function (path,method,headers,hostname) {
	let bro = new Object();
	bro.path=path||'';
	bro.method=method||'GET';
	bro.headers=headers||(this.access_token?{'Authorization':this.token_type+' '+this.access_token}:undefined);
	bro.hostname=hostname||'rest-'+(this.tier||'prod')+'.immedia-semi.com';
	bro.port=443;
	return bro;
}

Blink.prototype._toFormdataString = function (obj) {
    if (obj === null || typeof obj === 'undefined' || Object.keys(obj).length === 0) {
        return '';
    }
    return `${Object.keys(obj)
        .map(k => `${k}=${encodeURIComponent(obj[k])}`)
        .join('&')}`;
}

Blink.prototype._toQueryString = function (obj) {
    if (obj === null || typeof obj === 'undefined' || Object.keys(obj).length === 0) {
        return '';
    }
    return `?${this._toFormdataString(obj)}`;
}

Blink.prototype.is_errormessage = function (o) {
	if (o&&o.message) {
		this.write_log('>ERROR '+o.message+' (CODE:'+o.code+')');
		return true;
	} else {return false;}
}

Blink.prototype.write_log = function (s) {
	function getDateString() {let d=new Date(); return (new Date(d-d.getTimezoneOffset()*60000)).toISOString().slice(0, -5);}
	this.log.add(getDateString()+' '+s);
	// DEBUG
	// console.log(getDateString()+' '+s);
}

function Cache(max_items) {this.items=[];this.max_items=max_items||1;}
function Cacheitem(id,data) {this.id=id;this.data=data;}
Cache.prototype.add = function (cacheitem) {this.items.push(cacheitem); while (this.items.length>this.max_items) {this.items.splice(0,1)};}
Cache.prototype.get = function (id) {let f=this.items.find(i => i.id==id); return f?f.data:undefined}

function Logger(maxlength) {this.maxlength=(maxlength||25); this.list=[];}
Logger.prototype.add = function (s) {this.list.push(s); while (this.list.length>this.maxlength) {this.list.splice(0,1)};}
Logger.prototype.read = function (latest) {return latest?this.list[this.length-1]:this.list.reduce((a,c)=>a+c+'\n','');}

/* ============================================================================================== */
/* ============================================================================================== */
/* ============================================================================================== */

Blink.prototype.LOGIN = function (callback) {
	if (this.username&&this.password) {
		this.oauth_authorize_request((success)=>{
			if (success==true) {
				this.oauth_get_signin_page((CSRF_token)=>{
					if (CSRF_token) {
						this.oauth_signin((statusCode)=>{
							// statusCode 412 = 2fa required
							if (statusCode==412) {
								this.write_log('>OK LOGIN/REQUEST_2FA_CODE.');
								callback('{"message":"CLIENT VERIFICATION REQUIRED."}');
							} else {
								this.write_log('>OK LOGIN/NO 2FA_CODE REQUESTED. (?)');
								callback('{"message":"NO CLIENT VERIFICATION REQUIRED. (?)"}');								
							}	
							// this.write_log('> COOKIE     = '+this.cookie);
							// this.write_log('> CSRF_TOKEN = '+this.csrf_token);
							// this.write_log('> PIN        = ...see email...');
							// this.write_log('> VERIFIER   = '+this.code_verifier);
						})
					} else {
						this.write_log('>LOGIN: oauth_get_signin_page FAILED. NO CSRF_token.');
						callback('{"error":"LOGIN: oauth_get_signin_page FAILED. NO CSRF_token."}');
					}
				})
			} else {
				this.write_log('>LOGIN: oauth_authorize_request FAILED.');
				callback('{"error":"LOGIN: oauth_authorize_request FAILED."}');
			}
		})
	} else {
		this.write_log('>LOGIN: USERNAME AND PASSWORD REQUIRED.');
		callback('{"error":"LOGIN: USERNAME AND PASSWORD REQUIRED."}');
	}
}

Blink.prototype.VERIFY = function (pin,callback) {
	this.pin=pin;
	if (this.username&&this.password&&this.pin&&this.cookie&&this.csrf_token&&this.code_verifier) {
		this.oauth_verify_2fa((success)=>{
			if (success==true) {
				this.oauth_get_authorization_code((authorization_code)=>{
					if (authorization_code) {
						this.oauth_exchange_code_for_token((token)=>{
							if (token) {
								this.GET_ACCOUNT_TIER_TULSA((tier_info)=>{});
							} else {
								this.write_log('>VERIFY: oauth_exchange_code_for_token FAILED.');
								callback('{"error":"VERIFY: oauth_exchange_code_for_token FAILED."}');
							}
						})
					} else {
						this.write_log('>VERIFY: oauth_get_authorization_code FAILED.');
						callback('{"error":"VERIFY: oauth_get_authorization_code FAILED."}');
					}
				})
			} else {
				this.write_log('>VERIFY: oauth_verify_2fa FAILED.');
				callback('{"error":"VERIFY: oauth_verify_2fa FAILED."}');
			}
		})
	} else {
		this.write_log('>VERIFY: PIN REQUIRED.');
		callback('{"error":"VERIFY: PIN REQUIRED."}');
	}	
}

Blink.prototype.LOGOUT = function (callback) {
	this.username=undefined;
	this.password=undefined;
	//this.hardware_id=undefined;
	
	// LOGIN =>
	this.pin=undefined;

	// VERIFY =>
	this.access_token=undefined;
	this.refresh_token=undefined;
	this.token_type=undefined;
	clearTimeout(this.refresh_timeout);
	this.refresh_timeout=undefined;

	// GET_ACCOUNT_TIER_TULSA =>
	this.account_id=undefined;
	this.tier=undefined;
	this.tulsa_id=undefined;

	//this.accepted_age_of_data_in_seconds=undefined;
	this.client_verification_required=undefined;
	
	this.homescreen={};
	this.videoevents={};
	this.videoevent_media.clear();
	this.lastupdate=undefined;
	this.cache=new Cache(50);
	this.log=new Logger(150);

    this.write_log('>OK LOGOUT.');
	callback(JSON.stringify({}));
}

Blink.prototype.GET_INDEX = function (callback,force_update,force_cache) {
    function stopwatch(startdate) {if (typeof startdate != 'undefined') {return new Date()-startdate} else {return new Date()}}
    // if no update is needed, return cached values
    let cache_age=stopwatch(this.lastupdate)/1000;
    if ( force_cache || (cache_age<(this.accepted_age_of_data_in_seconds||cache_age)&&!force_update) ) {
		let homescreen_JSON=(this.homescreen?JSON.stringify(this.homescreen):'{}');
		let videoevents_JSON=(this.videoevents?JSON.stringify(this.videoevents):'{}');
		let r='{"lastupdate":"'+this.lastupdate+'","client_verification_required":'+this.client_verification_required+',"homescreen":'+homescreen_JSON+',"videoevents":'+videoevents_JSON+'}';
		this.write_log('>OK GET_INDEX [FROM CACHE] VALID FOR '+((this.accepted_age_of_data_in_seconds||cache_age)-cache_age).toFixed(0)+' SECONDS');
		callback(r);    	
    } else {
	    // else update
		if (this.account_id) {   

			let homescreen = new Promise((resolve)=>{this.GET_HOMESCREEN((r)=>{resolve(r)})});
			let videoevents = new Promise((resolve)=>{this.GET_VIDEO_EVENTS((r)=>{resolve(r)})});
			Promise.all([homescreen,videoevents]).then((values_of_all_promises_array)=>{
				this.lastupdate=stopwatch();
				this.write_log(this.videoevents.error?'>ERROR UPDATING VIDEOEVENTS':'>OK UPDATED STATUS (HOMESCREEN AND VIDEOEVENTS)');
				//this.write_log('>PROMISES: '+JSON.stringify(values_of_all_promises_array));
				this.write_log('>THIS.HOMESCREEN: '+JSON.stringify(this.homescreen));
				if (JSON.stringify(this.homescreen)===JSON.stringify({})) { /// TRY
					this.write_log('>NO DATA. CALLING LOGIN.');
					this.LOGIN(callback);
				} else {
					this.write_log('>DATA AVAILABLE/UPDATED.');
					this.GET_INDEX((r)=>{callback(r)},false,true);
				}
			});

		} else {this.write_log('>GET_INDEX: LOGIN REQUIRED.'); callback('{"error":"GET_INDEX: LOGIN REQUIRED."}');}	
    }
}

Blink.prototype.GET_HOMESCREEN = function (callback) {
    if (this.account_id) {    	
		this.request(this.get_blinkRequestOptions('/api/v3/accounts/'+this.account_id+'/homescreen'),'',false,(r)=>{
			let rj=undefined; try {rj=JSON.parse(r)} catch(e){r=undefined}; 
			if (!this.is_errormessage(rj)) {
				this.homescreen=rj;
				if (this.homescreen && this.homescreen.cameras) {

					// some cams are listed as "owls" or "doorbells"
					// copy them to cameras-list
					let also_show_owls_and_doorbells=true;
					if (also_show_owls_and_doorbells) {
						if (this.homescreen.owls) {
							let cams_and_owls = this.homescreen.cameras.concat(this.homescreen.owls);
							this.homescreen.cameras=cams_and_owls;
						}				
						if (this.homescreen.doorbells) {
							let cams_and_doorbells = this.homescreen.cameras.concat(this.homescreen.doorbells);
							this.homescreen.cameras=cams_and_doorbells;
						}				
					}

					// store last thumbnail_updated_at - and sort
					this.homescreen.cameras.forEach((c)=>{
						let ts=(/ts=(\d*)/g.exec(c.thumbnail)); 
						if (ts) {
							// if it's an automated video-thumbnail, there will be a "ts" in the thumbnail-URL ...
							c.thumbnail_updated_at=ts[1]; 
						}
						let type=(/\/networks\/\d*\/([^\/]*)/g.exec(c.thumbnail)); 
						if (type) {
							// /api/v3/media/accounts/114085/networks/130773/catalina/120174/thumbnail/thumbnail.jpg?ts=1760729764
							c.type=type[1]; 
						}

					});
					this.homescreen.cameras.sort((a,b)=>b.thumbnail_updated_at-a.thumbnail_updated_at);

				};
		     	this.write_log('>OK GET_HOMESCREEN');
		     	this.homescreen={cameras:this.homescreen.cameras}; // this is all we need
				this.homescreen.cameras=this.homescreen.cameras.map(c=>{ return {// this is all we need
		     		id:c.id,
		     		network_id:c.network_id,
		     		type:c.type,
		     		thumbnail:c.thumbnail,
		     		thumbnail_updated_at:c.thumbnail_updated_at,
		     		name:c.name,
		     		signals:{temp:c.signals?c.signals.temp:undefined},
		     		status:c.status
				}});

				callback(JSON.stringify(this.homescreen));
			} else {
				this.write_log('>ERROR DID NOT GET_HOMESCREEN');
				this.homescreen={};
				callback(r); 
			}
		});
    } else {this.write_log('>ERROR ACCOUNT_ID REQUIRED.'); callback('{"error":"ACCOUNT_ID REQUIRED."}');}
}

Blink.prototype.GET_VIDEO_EVENTS = function (callback) {
    if (this.account_id) {
		const since=Date.now()-24*60*60*1000;
		const entries=new Map();
		const seen_keys=new Set();
		let pages=0;
		const fail=(message)=>{
			this.write_log('>ERROR GET_VIDEO_EVENTS: '+message);
			this.videoevents={error:message};
			callback(JSON.stringify(this.videoevents));
		};
		const finish=()=>{
			const videos=Array.from(entries.values()).sort((a,b)=>b.timestamp-a.timestamp).slice(0,6);
			videos.forEach(video=>{
				this.videoevent_media.delete(video.id);
				this.videoevent_media.set(video.id,video.paths);
			});
			while (this.videoevent_media.size>50) {
				this.videoevent_media.delete(this.videoevent_media.keys().next().value);
			}
			this.videoevents={media:videos.map(video=>({
				id:video.id, thumbnail:video.paths.thumbnail, created_at:video.created_at
			}))};
			this.write_log('>OK GET_VIDEO_EVENTS');
			callback(JSON.stringify(this.videoevents));
		};
		const get_page=(key)=>{
			if (++pages>100) {fail('Pagination limit exceeded'); return}
			let path='/api/v4/accounts/'+this.account_id+'/media';
			if (key!==undefined) {path+='?pagination_key='+encodeURIComponent(key)}
			this.request(this.get_blinkRequestOptions(path),'',false,(r,res)=>{
				if (!res || res.statusCode<200 || res.statusCode>=300) {
					fail('Media request failed'+(res?' (HTTP '+res.statusCode+')':''));
					return;
				}
				let page;
				try {
					page=JSON.parse(r,(name,value,context)=>{
						if (name==='pagination_key' && typeof value==='number' && !Number.isSafeInteger(value)) {
							if (!context || !context.source) {throw new Error('Unsupported large pagination key')}
							return context.source;
						}
						return value;
					});
				} catch (error) {fail('Invalid media response: '+error.message); return}
				if (!page || !Array.isArray(page.media) || this.is_errormessage(page)) {
					fail('Invalid media response');
					return;
				}
				for (const item of page.media) {
					if (!item || item.deleted || item.source==='snapshot' || !item.media) {continue}
					const timestamp=Date.parse(item.created_at);
					const media=this.get_media_path(item.media);
					const thumbnail=item.thumbnail?this.get_media_path(item.thumbnail):undefined;
					if (!media || (item.thumbnail && !thumbnail) || !Number.isFinite(timestamp)) {
						fail('Invalid video entry in media response');
						return;
					}
					if (timestamp<since) {continue}
					const id=crypto.createHash('sha256').update(media).digest('hex');
					entries.set(id,{id:id, timestamp:timestamp, created_at:item.created_at,
						paths:{media:media, thumbnail:thumbnail}});
				}
				const page_is_older=page.media.length>0 && page.media.every(item=>{
					const timestamp=item && Date.parse(item.created_at);
					return Number.isFinite(timestamp) && timestamp<since;
				});
				const next=page.pagination_key;
				if (next===undefined || next===null || next==='' || next===0 || page_is_older) {finish(); return}
				if ((typeof next!=='string' && typeof next!=='number') || seen_keys.has(String(next))) {
					fail('Invalid or repeated pagination key');
					return;
				}
				seen_keys.add(String(next));
				get_page(String(next));
			});
		};
		get_page();
    } else {this.write_log('>ERROR ACCOUNT_ID REQUIRED.'); callback('{"error":"ACCOUNT_ID REQUIRED."}');}
}

Blink.prototype.get_media_path = function (address) {
	if (typeof address!=='string' || !address || address.startsWith('//') ||
		(!address.startsWith('/') && !address.startsWith('https://'))) {return undefined}
	try {
		const base='https://'+this.get_blinkRequestOptions('').hostname;
		const url=new URL(address,base);
		if (url.origin!==base || url.username || url.password || url.hash) {return undefined}
		return url.pathname+url.search;
	} catch (error) {
		this.write_log('>ERROR INVALID MEDIA URL: '+error.message);
		return undefined;
	}
}

Blink.prototype.GET_IMAGE = function (cam_id,callback) {
	if (this.homescreen&&this.homescreen.cameras) {
		let cam_array_number=this.homescreen.cameras.findIndex((c)=>cam_id==c.id);
		if (cam_array_number==-1) {cam_array_number=0}
		let image=this.homescreen.cameras[cam_array_number].thumbnail+'.jpg';
		let cached=this.cache.get(image);
		if (cached) {
		    this.write_log('>OK GET_IMAGE [FROM CACHE] '+image);
			callback(cached);
		} else {
		    this.request(this.get_blinkRequestOptions(image),'',true,(r)=>{
		    	this.write_log('>OK GET_IMAGE '+image);
		    	this.cache.add(new Cacheitem(image,r));
		    	callback(r);
		    });	
		}
	} else {this.write_log('>ERROR IMAGE/CAM NOT AVAILABLE.'); callback('{"error":"IMAGE/CAM NOT AVAILABLE."}');}
}

Blink.prototype.UPDATE_CAM = function (cam_id,n,callback) {
	if (this.homescreen&&this.homescreen.cameras) {
		let cam_array_number=this.homescreen.cameras.findIndex((c)=>cam_id==c.id);
		if (cam_array_number==-1) {cam_array_number=0}
		cam_id=this.homescreen.cameras[cam_array_number].id;
		let network_id=this.homescreen.cameras[cam_array_number].network_id;
		if (network_id) {
		    // catalina: /network/{NetworkID}/camera/{CameraID}/thumbnail
			let path='/network/'+network_id+'/camera/'+cam_id;
		    // owl: /api/v1/accounts/{accountID}/networks/{NetworkID}/owls/{CameraID}/thumbnail
			if (this.homescreen.cameras[cam_array_number].type=='owl') {path='/api/v1/accounts/'+this.account_id+'/networks/'+network_id+'/owls/'+cam_id;}
		    // lotus: /api/v1/accounts/{accountID}/networks/{NetworkID}/doorbells/{CameraID}/thumbnail
			if (this.homescreen.cameras[cam_array_number].type=='lotus') {path='/api/v1/accounts/'+this.account_id+'/networks/'+network_id+'/doorbells/'+cam_id;}
		    this.request(this.get_blinkRequestOptions(path+'/thumbnail','POST'),'',false,(r)=>{
		     	this.write_log('>OK UPDATE_CAM '+cam_id+' @ '+network_id);
		     	callback(r);
		    });
		}
	} else {this.write_log('>ERROR CAM/NETWORK NOT AVAILABLE.'); callback('{"error":"CAM/NETWORK NOT AVAILABLE."}');}
}

Blink.prototype.CAPTURE_VIDEO = function (cam_id,n,callback) {
	if (this.homescreen&&this.homescreen.cameras) {
		let cam_array_number=this.homescreen.cameras.findIndex((c)=>cam_id==c.id);
		if (cam_array_number==-1) {cam_array_number=0}
		cam_id=this.homescreen.cameras[cam_array_number].id;
		let network_id=this.homescreen.cameras[cam_array_number].network_id;
		if (network_id) {
		    // catalina: /network/{NetworkID}/camera/{CameraID}/clip
			let path='/network/'+network_id+'/camera/'+cam_id;
		    // owl: /api/v1/accounts/{accountID}/networks/{NetworkID}/owls/{CameraID}/clip
			if (this.homescreen.cameras[cam_array_number].type=='owl') {path='/api/v1/accounts/'+this.account_id+'/networks/'+network_id+'/owls/'+cam_id;}
		    // lotus: /api/v1/accounts/{accountID}/networks/{NetworkID}/doorbells/{CameraID}/clip
			if (this.homescreen.cameras[cam_array_number].type=='lotus') {path='/api/v1/accounts/'+this.account_id+'/networks/'+network_id+'/doorbells/'+cam_id;}
		    this.request(this.get_blinkRequestOptions(path+'/clip','POST'),'',false,(r)=>{
		     	this.write_log('>OK CAPTURE_VIDEO '+cam_id+' @ '+network_id);
		    	callback(r);
		    });
		}
	} else {this.write_log('>ERROR CAM/NETWORK NOT AVAILABLE.'); callback('{"error":"CAM/NETWORK NOT AVAILABLE."}');}
}

Blink.prototype.GET_COMMAND_STATUS = function (cam_id,command_id,callback) {
	if (this.homescreen&&this.homescreen.cameras&&command_id) {
		let cam_array_number=this.homescreen.cameras.findIndex((c)=>cam_id==c.id);
		if (cam_array_number==-1) {cam_array_number=0}
		let network_id=this.homescreen.cameras[cam_array_number].network_id;
		if (network_id) {
		    this.request(this.get_blinkRequestOptions('/network/'+network_id+'/command/'+command_id,'GET'),'',false,(r)=>{
		     	this.write_log('>OK COMMAND_STATUS '+command_id+' @ '+network_id);
		    	callback(r);
		    });
		}
	} else {this.write_log('>ERROR COMMAND_STATUS NOT AVAILABLE.'); callback('{"error":"COMMAND_STATUS NOT AVAILABLE."}');}
}

Blink.prototype.GET_MEDIA = function (m,callback) {
	let id=m || (this.videoevents.media && this.videoevents.media[0] && this.videoevents.media[0].id);
	let paths=this.videoevent_media.get(String(id));
	let media=paths && paths.media;
	if (media) {
		let cached=this.cache.get(media);
		if (cached) {
		    this.write_log('>OK GET_MEDIA [FROM CACHE] '+media);
			callback(cached);
		} else {
		    this.request(this.get_blinkRequestOptions(media),'',true,(r,res)=>{
				if (!res || res.statusCode<200 || res.statusCode>=300) {
					this.write_log('>ERROR GET_MEDIA '+media+(res?' HTTP '+res.statusCode:''));
					callback(undefined);
					return;
				}
		    	this.write_log('>OK GET_MEDIA '+media);
		    	this.cache.add(new Cacheitem(media,r));
		    	callback(r);
		    });
		}	
	} else {this.write_log('>ERROR MEDIA NOT AVAILABLE.'); callback(undefined);}
}

Blink.prototype.GET_MEDIA_THUMBNAIL = function (t,callback) {
	let id=t || (this.videoevents.media && this.videoevents.media[0] && this.videoevents.media[0].id);
	let paths=this.videoevent_media.get(String(id));
	let thumbnail=paths && paths.thumbnail;
	if (thumbnail) {
		let cached=this.cache.get(thumbnail);
		if (cached) {
		    this.write_log('>OK GET_MEDIA_THUMBNAIL [FROM CACHE] '+thumbnail);
			callback(cached);
		} else {
		    this.request(this.get_blinkRequestOptions(thumbnail),'',true,(r,res)=>{
				if (!res || res.statusCode<200 || res.statusCode>=300) {
					this.write_log('>ERROR GET_MEDIA_THUMBNAIL '+thumbnail+(res?' HTTP '+res.statusCode:''));
					callback(undefined);
					return;
				}
		    	this.write_log('>OK GET_MEDIA_THUMBNAIL '+thumbnail);
		    	this.cache.add(new Cacheitem(thumbnail,r));
		    	callback(r);
		    });	
		}

	} else {this.write_log('>ERROR MEDIA_THUMBNAIL NOT AVAILABLE.'); callback(undefined);}
}
