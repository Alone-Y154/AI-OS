#![cfg(target_os = "linux")]

use std::env;
use std::ffi::c_void;
use std::fs;
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::os::unix::fs::{FileTypeExt, PermissionsExt};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

const AF_UNIX: i32 = 1;
const SOCK_SEQPACKET: i32 = 5;
const SOCK_CLOEXEC: i32 = 0o2000000;
const MSG_TRUNC: i32 = 0x20;
const MSG_NOSIGNAL: i32 = 0x4000;
const MAX_PACKET_BYTES: usize = 65_536;
const MAX_CONNECTIONS: usize = 128;
const DEFAULT_LISTEN: &str = "/run/aetheros/aether-ipcd.sock";
const DEFAULT_BACKEND: &str = "/run/aetheros/aetherd.sock";

const BACKEND_UNAVAILABLE: &[u8] = br#"{"protocol":"aether.alpha.ipc","version":1,"requestId":"request_invalid","ok":false,"error":{"code":"internal_error","message":"The private alpha runtime is unavailable","details":{}}}"#;
const PACKET_TOO_LARGE: &[u8] = br#"{"protocol":"aether.alpha.ipc","version":1,"requestId":"request_invalid","ok":false,"error":{"code":"quota_exceeded","message":"The alpha IPC packet exceeds 65536 bytes","details":{"maxPacketBytes":65536}}}"#;

#[repr(C)]
struct SockAddrUn {
    sun_family: u16,
    sun_path: [i8; 108],
}

extern "C" {
    fn socket(domain: i32, socket_type: i32, protocol: i32) -> i32;
    fn bind(socket: i32, address: *const c_void, address_len: u32) -> i32;
    fn listen(socket: i32, backlog: i32) -> i32;
    fn accept4(socket: i32, address: *mut c_void, address_len: *mut u32, flags: i32) -> i32;
    fn recv(socket: i32, buffer: *mut c_void, length: usize, flags: i32) -> isize;
    fn send(socket: i32, buffer: *const c_void, length: usize, flags: i32) -> isize;
}

#[derive(Debug)]
struct Options {
    listen: PathBuf,
    backend: PathBuf,
    socket_mode: u32,
}

fn usage() -> &'static str {
    "usage: aether-ipcd [--listen PATH] [--backend PATH] [--socket-mode OCTAL]"
}

fn parse_mode(value: &str) -> Result<u32, String> {
    let mode = u32::from_str_radix(value, 8)
        .map_err(|_| "--socket-mode must be an octal mode such as 0660".to_owned())?;
    if mode > 0o7777 {
        return Err("--socket-mode exceeds 07777".to_owned());
    }
    Ok(mode)
}

fn parse_args() -> Result<Options, String> {
    let mut options = Options {
        listen: PathBuf::from(DEFAULT_LISTEN),
        backend: PathBuf::from(DEFAULT_BACKEND),
        socket_mode: 0o660,
    };
    let mut args = env::args().skip(1);
    while let Some(option) = args.next() {
        if option == "--help" || option == "-h" {
            println!("{}", usage());
            std::process::exit(0);
        }
        let value = args
            .next()
            .ok_or_else(|| format!("missing value for '{option}'"))?;
        match option.as_str() {
            "--listen" => options.listen = PathBuf::from(value),
            "--backend" => options.backend = PathBuf::from(value),
            "--socket-mode" => options.socket_mode = parse_mode(&value)?,
            _ => return Err(format!("unknown option '{option}'; {}", usage())),
        }
    }
    Ok(options)
}

fn io_result(result: i32) -> io::Result<()> {
    if result < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn socket_address(path: &Path) -> io::Result<SockAddrUn> {
    let bytes = path.as_os_str().as_encoded_bytes();
    if bytes.is_empty() || bytes.len() >= 108 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Unix socket path must be between 1 and 107 bytes",
        ));
    }
    if bytes.contains(&0) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Unix socket path cannot contain NUL",
        ));
    }
    let mut address = SockAddrUn {
        sun_family: AF_UNIX as u16,
        sun_path: [0; 108],
    };
    for (index, byte) in bytes.iter().enumerate() {
        address.sun_path[index] = *byte as i8;
    }
    Ok(address)
}

fn remove_stale_socket(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_socket() => fs::remove_file(path),
        Ok(_) => Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            format!("refusing to replace non-socket path '{}'", path.display()),
        )),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn bind_listener(path: &Path, mode: u32) -> io::Result<OwnedFd> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    remove_stale_socket(path)?;
    let address = socket_address(path)?;
    let raw = unsafe { socket(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0) };
    if raw < 0 {
        return Err(io::Error::last_os_error());
    }
    let owned = unsafe { OwnedFd::from_raw_fd(raw) };
    let bind_result = unsafe {
        bind(
            owned.as_raw_fd(),
            &address as *const SockAddrUn as *const c_void,
            std::mem::size_of::<SockAddrUn>() as u32,
        )
    };
    if let Err(error) = io_result(bind_result) {
        let _ = fs::remove_file(path);
        return Err(error);
    }
    fs::set_permissions(path, fs::Permissions::from_mode(mode))?;
    io_result(unsafe { listen(owned.as_raw_fd(), MAX_CONNECTIONS as i32) })?;
    Ok(owned)
}

fn receive_packet(socket: RawFd, buffer: &mut [u8]) -> io::Result<Option<usize>> {
    let received = unsafe {
        recv(
            socket,
            buffer.as_mut_ptr() as *mut c_void,
            buffer.len(),
            MSG_TRUNC,
        )
    };
    if received < 0 {
        return Err(io::Error::last_os_error());
    }
    if received == 0 {
        return Ok(None);
    }
    Ok(Some(received as usize))
}

fn send_packet(socket: RawFd, packet: &[u8]) -> io::Result<()> {
    let sent = unsafe {
        send(
            socket,
            packet.as_ptr() as *const c_void,
            packet.len(),
            MSG_NOSIGNAL,
        )
    };
    if sent < 0 {
        return Err(io::Error::last_os_error());
    }
    if sent as usize != packet.len() {
        return Err(io::Error::new(
            io::ErrorKind::WriteZero,
            "short SOCK_SEQPACKET send",
        ));
    }
    Ok(())
}

fn connect_backend(path: &Path) -> io::Result<UnixStream> {
    let stream = UnixStream::connect(path)?;
    let timeout = Some(Duration::from_secs(30));
    stream.set_read_timeout(timeout)?;
    stream.set_write_timeout(timeout)?;
    Ok(stream)
}

fn proxy_connection(client: OwnedFd, backend_path: &Path) -> io::Result<()> {
    let mut receive_buffer = vec![0_u8; MAX_PACKET_BYTES];
    let mut backend: Option<UnixStream> = None;
    loop {
        let Some(length) = receive_packet(client.as_raw_fd(), &mut receive_buffer)? else {
            return Ok(());
        };
        if length > MAX_PACKET_BYTES {
            send_packet(client.as_raw_fd(), PACKET_TOO_LARGE)?;
            return Ok(());
        }
        if backend.is_none() {
            match connect_backend(backend_path) {
                Ok(stream) => backend = Some(stream),
                Err(_) => {
                    send_packet(client.as_raw_fd(), BACKEND_UNAVAILABLE)?;
                    return Ok(());
                }
            }
        }
        let stream = backend.as_mut().expect("backend was initialized");
        stream.write_all(&(length as u32).to_be_bytes())?;
        stream.write_all(&receive_buffer[..length])?;

        let mut response_header = [0_u8; 4];
        stream.read_exact(&mut response_header)?;
        let response_length = u32::from_be_bytes(response_header) as usize;
        if response_length == 0 || response_length > MAX_PACKET_BYTES {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "private backend returned an invalid frame length",
            ));
        }
        let mut response = vec![0_u8; response_length];
        stream.read_exact(&mut response)?;
        send_packet(client.as_raw_fd(), &response)?;
    }
}

struct ConnectionGuard(Arc<AtomicUsize>);

impl Drop for ConnectionGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

fn run(options: Options) -> io::Result<()> {
    let listener = bind_listener(&options.listen, options.socket_mode)?;
    eprintln!(
        "aether-ipcd Phase 1 proxy listening at {} -> {}",
        options.listen.display(),
        options.backend.display()
    );
    let connections = Arc::new(AtomicUsize::new(0));
    loop {
        let raw = unsafe {
            accept4(
                listener.as_raw_fd(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                SOCK_CLOEXEC,
            )
        };
        if raw < 0 {
            let error = io::Error::last_os_error();
            if error.kind() == io::ErrorKind::Interrupted {
                continue;
            }
            return Err(error);
        }
        let client = unsafe { OwnedFd::from_raw_fd(raw) };
        if connections.fetch_add(1, Ordering::AcqRel) >= MAX_CONNECTIONS {
            connections.fetch_sub(1, Ordering::AcqRel);
            drop(client);
            continue;
        }
        let guard = ConnectionGuard(Arc::clone(&connections));
        let backend = options.backend.clone();
        thread::spawn(move || {
            let _guard = guard;
            if let Err(error) = proxy_connection(client, &backend) {
                eprintln!("aether-ipcd connection closed: {error}");
            }
        });
    }
}

fn main() {
    let options = parse_args().unwrap_or_else(|message| {
        eprintln!("aether-ipcd: {message}");
        std::process::exit(2);
    });
    if let Err(error) = run(options) {
        eprintln!("aether-ipcd: {error}");
        std::process::exit(1);
    }
}
