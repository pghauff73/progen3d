#pragma once
#include <chrono>
#include <ctime>
#include <filesystem>
#include <future>
#include <spawn.h>
#include <sys/wait.h>
#include <unistd.h>
#include <cerrno>
#include <cstdlib>

// Keep keyring and network I/O off the render thread. Only a signed,
// device-bound desktop lease supplies an expiry. Never accept a launch flag.
class DesktopEditorLease {
    using Clock = std::chrono::steady_clock;
    Clock::time_point refreshAt{};
    std::time_t expires = 0;
    std::future<std::time_t> pending;

    static std::time_t check() {
        std::error_code error;
        auto binary = std::filesystem::read_symlink("/proc/self/exe", error);
        if (error) return 0;
        auto script = (binary.parent_path() / "activation/progen3d_device.py").string();
        int channel[2];
        if (pipe(channel)) return 0;
        posix_spawn_file_actions_t actions;
        if (posix_spawn_file_actions_init(&actions)) {
            close(channel[0]); close(channel[1]); return 0;
        }
        pid_t child;
        char python[] = "/usr/bin/python3", isolated[] = "-I", mode[] = "check";
        char *args[] = {python, isolated, script.data(), mode, nullptr};
        bool started = !posix_spawn_file_actions_adddup2(&actions, channel[1], STDOUT_FILENO)
            && !posix_spawn_file_actions_addclose(&actions, channel[0])
            && !posix_spawnp(&child, python, &actions, nullptr, args, environ);
        posix_spawn_file_actions_destroy(&actions);
        close(channel[1]);
        char output[128]{};
        auto count = read(channel[0], output, sizeof(output)-1);
        close(channel[0]);
        if (!started) return 0;
        int status;
        while (waitpid(child, &status, 0) < 0) if (errno != EINTR) return 0;
        if (!WIFEXITED(status) || WEXITSTATUS(status) || count <= 0) return 0;
        return std::strtoll(output, nullptr, 10);
    }
public:
    bool mayEdit() {
        auto now = Clock::now();
        if (pending.valid() && pending.wait_for(std::chrono::seconds(0)) == std::future_status::ready) {
            expires = pending.get();
            refreshAt = now + std::chrono::seconds(expires ? 60 : 15);
        }
        if (!pending.valid() && now >= refreshAt)
            pending = std::async(std::launch::async, check);
        return expires > std::time(nullptr);
    }
};
