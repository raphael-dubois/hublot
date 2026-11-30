//! Recompile le crate quand une migration change : `sqlx::migrate!` les
//! embarque à la compilation, sans ce script elles pourraient être obsolètes.
fn main() {
    println!("cargo:rerun-if-changed=../../migrations");
}
