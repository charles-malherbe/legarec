//! The one door to the API. The screens give a method, the end of an address and a body; the server, the origin and the
//! cookies are decided here.
use crate::{
    signals, state,
    state::{App, lock},
    vault, windows,
};
use legarec_core::addresses::is_api_path;
use reqwest::{
    Method,
    header::{CONTENT_TYPE, COOKIE, HeaderValue, ORIGIN, SET_COOKIE},
};
use serde::Serialize;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const API: &str = "https://api.legarec.fr/staff";
/// The API answers the changes of this portal only.
pub const PORTAL: &str = "https://espace.legarec.fr";
/// What a screen reads of an answer: never `Set-Cookie`.
const READ: [&str; 5] = ["content-type", "content-disposition", "x-cents-separator", "x-maintenance-starts", "x-maintenance-ends"];

#[derive(Default)]
pub struct Ask {
    pub method: String,
    pub path: String,
    pub kind: Option<String>,
    pub key: Option<String>,
    pub background: bool,
    pub body: Vec<u8>,
}
#[derive(Serialize)]
pub struct Head {
    pub status: u16,
    pub headers: Vec<(String, String)>,
}

#[derive(Debug)]
pub enum Refusal {
    Address,
    Network,
}

pub fn client(version: &str) -> reqwest::Result<reqwest::Client> {
    let system = if cfg!(target_os = "macos") { "Mac OS X" } else { "Windows" };
    reqwest::Client::builder()
        .user_agent(format!("LegarecDesktop/{version} ({system})"))
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(120))
        .build()
}

pub async fn ask(app: &AppHandle, ask: Ask) -> Result<(Head, Vec<u8>), Refusal> {
    let method = match ask.method.as_str() {
        "GET" => Method::GET,
        "POST" => Method::POST,
        "PUT" => Method::PUT,
        "DELETE" => Method::DELETE,
        _ => return Err(Refusal::Address),
    };
    if !is_api_path(&ask.path) {
        return Err(Refusal::Address);
    }
    let app_state = app.state::<App>();
    let mut request = app_state.client.request(method.clone(), format!("{API}{}", ask.path)).header(ORIGIN, PORTAL);
    let cookies = lock(&app_state.session).jar.header(state::now());
    if let Some(mut cookies) = cookies.and_then(|text| HeaderValue::from_str(&text).ok()) {
        cookies.set_sensitive(true);
        request = request.header(COOKIE, cookies);
    }
    if let Some(kind) = ask.kind {
        request = request.header(CONTENT_TYPE, kind);
    }
    if let Some(key) = ask.key {
        request = request.header("idempotency-key", key);
    }
    if ask.background {
        request = request.header("x-background", "1");
    }
    if method != Method::GET {
        request = request.body(ask.body);
    }
    let response = request.send().await.map_err(|_| Refusal::Network)?;
    let status = response.status().as_u16();
    receive(app, &response);
    let headers = READ.iter().filter_map(|name| Some(((*name).to_owned(), response.headers().get(*name)?.to_str().ok()?.to_owned()))).collect();
    let body = response.bytes().await.map_err(|_| Refusal::Network)?.to_vec();
    follow(app, &ask.path, status, &body);
    Ok((Head { status, headers }, body))
}

/// The cookies first: the next request may leave before the body of this one is read.
fn receive(app: &AppHandle, response: &reqwest::Response) {
    let sent: Vec<&str> = response.headers().get_all(SET_COOKIE).iter().filter_map(|value| value.to_str().ok()).collect();
    if sent.is_empty() {
        return;
    }
    let now = state::now();
    let app_state = app.state::<App>();
    let mut session = lock(&app_state.session);
    for cookie in sent {
        session.jar.receive(cookie, now);
    }
    let lasting = session.jar.lasting(now);
    if lasting != session.kept {
        session.kept = lasting.clone();
        // One write at a time, in this order: the lock is held.
        vault::write(&lasting);
    }
}

/// What an answer says of the session, whoever asked.
fn follow(app: &AppHandle, path: &str, status: u16, body: &[u8]) {
    let route = path.split('?').next().unwrap_or_default();
    let signing = route.starts_with("/auth/");
    let ended = (status == 401 && !signing) || (route == "/auth/logout" && status < 400);
    // Refused behind the lock, or locked just now: at once, before the next question.
    let locked = (status == 423 && body.windows(8).any(|part| part == b"\"LOCKED\"")) || (route == "/auth/lock" && status < 300);
    if ended || locked {
        signals::close(app, ended);
        // Locked, each window shows the lock screen, and what was typed there is found again.
        if ended {
            windows::close_cases(app);
        }
    } else if (200..300).contains(&status) && !signing {
        // In a statement of its own: the lock is given back before the widget asks for it.
        let known = std::mem::replace(&mut lock(&app.state::<App>().session).open, true);
        if !known {
            windows::widget(app);
        }
        if route == "/shell" {
            signals::shell(app, body);
        }
    } else if status == 426 {
        let _ = app.emit("outdated", ());
    }
}
