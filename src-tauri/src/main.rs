// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// 中文注释：是什么：main 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 main 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn main() {
    random_token_studio_lib::run();
}
