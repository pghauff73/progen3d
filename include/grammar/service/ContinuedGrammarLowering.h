#pragma once

#include <algorithm>
#include <cmath>
#include <functional>
#include <iomanip>
#include <optional>
#include <regex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace continuation {

struct Turn {
    std::string angle;
    std::string axis;
};

struct ShapeDefinition {
    std::string name, body, parameter, count, base;
    std::optional<Turn> turn;
    std::optional<std::string> advance;
    int line = 0, predecessor = -1, visits = 1;
    bool resolving = false, resolved = false, implicit = false;
    std::string nativeName() const { return "ContinuedShape" + std::to_string(line + 1); }
};

// Lower only the continued dialect. The existing semantic and execution budgets
// still apply to all generated native calls and to the private geometry probes.
class ContinuedGrammarLowering {
public:
    using Measurement = std::function<double(const std::string &)>;
    explicit ContinuedGrammarLowering(Measurement measurement)
        : measure(std::move(measurement)) {}

    static bool accepts(const std::vector<std::string> &lines) {
        static const std::regex header(R"(^\s*[A-Za-z]\w*\s*(?:\(\w*\)\s*\w*\s*:|->\s*\w+\(\)\s*\d*\s*:))");
        for (const auto &line : lines) {
            if (line.find(':') != std::string::npos &&
                std::regex_search(line.substr(0, 256), header)) return true;
        }
        return false;
    }

    int diagnosticLine() const { return location; }

    std::vector<std::string> lower(const std::vector<std::string> &source) {
        readDefinitions(source);
        for (auto &shape : shapes) resolve(shape);
        std::vector<std::string> output(source.size());
        for (const auto &shape : shapes) output[shape.line] = bodies.at(shape.line);
        const auto &root = entry < 0 ? *lastResolved : shapes.at(entry);
        if (entry >= 0) {
            // Keep the Start line as the entry point. Its lowered body already
            // references immutable versions of every earlier definition.
            output[root.line].replace(0, root.nativeName().size(), "Start");
        } else {
            output.push_back("Start -> " + root.nativeName());
        }
        return output;
    }

private:
    int location = 0, entry = -1, references = 0;
    std::vector<ShapeDefinition> shapes;
    const ShapeDefinition *lastResolved = nullptr;
    std::vector<std::string> bodies;
    std::string rules, theta;
    Measurement measure;

    static void require(bool valid, const std::string &message) {
        if (!valid) throw std::invalid_argument(message);
    }

    static std::string trim(std::string text) {
        auto start = text.find_first_not_of(" \t\r");
        if (start == std::string::npos) return {};
        return text.substr(start, text.find_last_not_of(" \t\r") - start + 1);
    }

    void readDefinitions(const std::vector<std::string> &source) {
        static const std::regex header(R"(^([A-Za-z]\w*)\s*(?:\(([^)]*)\)\s*)?(\w*)\s*(->|:)\s*)");
        static const std::regex alias(R"((\w+)\s*\(\s*\)\s*(\d*)\s*:\s*(\.+))");
        static const std::regex invocation(R"((\w+)\s*\(\s*(\d+)\s*\))");
        static const std::regex binding(R"(Theta\((-?[0-9.]+)deg\))");
        std::size_t size = 0;
        int previous = -1;
        bodies.resize(source.size());
        for (const auto &line : source) {
            size += line.size() + 1;
            require(size <= 20001, "Continued source exceeds 20000 characters.");
            std::string text = trim(line.substr(0, std::min(line.find('#'), line.find("//"))));
            std::smatch match;
            if (text.empty()) { ++location; continue; }
            if (text.size() < 128 && std::regex_match(text, match, binding)) {
                theta = match[1]; ++location; continue;
            }
            if (!std::regex_search(text, match, header)) {
                require(!shapes.empty(), "Expected a continued shape definition.");
                shapes.back().body += " " + text;
                ++location;
                continue;
            }
            require(shapes.size() < 64 && match[1].length() <= 40, "Too many definitions or long shape name.");
            ShapeDefinition shape;
            shape.line = location++;
            shape.name = match[1];
            shape.parameter = match[2];
            shape.count = match[3];
            shape.predecessor = previous;
            shape.body = match.suffix();
            if (shape.name == "Start" && !match[2].matched) {
                require(entry < 0, "Duplicate Start.");
                entry = static_cast<int>(shapes.size());
            } else previous = static_cast<int>(shapes.size());
            if (match[4] == ":") {
                shape.base = shape.name;
                shape.implicit = true;
            } else require(shape.count.empty(), "Unexpected rule count.");
            shapes.push_back(shape);
        }
        require(!shapes.empty(), "Missing continued shape.");
        for (auto &shape : shapes) {
            location = shape.line;
            std::smatch match;
            if (shape.body.size() < 1024 && std::regex_match(shape.body, match, alias)) {
                shape.base = match[1];
                shape.count = match[2];
                auto dots = match[3].str();
                shape.body = dots;
            }
        }
        if (entry < 0) return;
        auto &start = shapes.at(entry);
        location = start.line;
        std::smatch call;
        if (start.body.size() < 128 && std::regex_match(start.body, call, invocation)) {
            auto &target = lookup(start, call[1], false);
            require(!target.parameter.empty() && target.parameter == target.count,
                    "Bind the count parameter in the shape header.");
            target.count = call[2];
            start.body = target.name + "()";
        }
    }

    ShapeDefinition &lookup(ShapeDefinition &source, const std::string &name, bool implicit) {
        ShapeDefinition *prior = nullptr, *forward = nullptr;
        for (auto &shape : shapes) {
            if (&source == &shape || shape.name != name) continue;
            if (shape.line < source.line) prior = &shape;
            else if (!forward) forward = &shape;
        }
        if (prior) return *prior;
        if (implicit && source.predecessor >= 0) return shapes.at(source.predecessor);
        require(forward != nullptr, "Missing continued shape " + name + ".");
        return *forward;
    }

    std::string step(ShapeDefinition &shape) {
        if (!shape.advance) {
            double width = shape.turn ? 0 : measure("Start -> " + shape.nativeName() + "\n" + rules);
            require(std::isfinite(width) && width >= 0, "Invalid measured advance.");
            std::ostringstream shift;
            shift.imbue(std::locale::classic());
            if (width > 0) shift << " T(" << std::fixed << std::setprecision(12) << width << " 0 0)";
            shape.advance = shift.str();
        }
        return *shape.advance;
    }

    ShapeDefinition &reference(ShapeDefinition &shape, const std::string &name, bool implicit) {
        auto &target = lookup(shape, name, implicit);
        resolve(target);
        location = shape.line;
        return target;
    }

    void appendCall(ShapeDefinition &shape, ShapeDefinition &target, int depth,
                    bool dot, std::string &result) {
        shape.visits += target.visits;
        require(++references <= 512 && shape.visits <= 4096, "Continuation budget exceeded.");
        result += " " + target.nativeName() + (dot ? step(target) : "") + " ";
        if (!depth) shape.turn = target.turn;
    }

    std::string turnCommand(ShapeDefinition &shape, const std::smatch &match) {
        std::string angle = match[1], axis = match[2];
        if (angle == "." || axis == ".") {
            require(!shape.base.empty(), "Rotation requires a continued shape.");
            const auto &target = reference(shape, shape.base, shape.implicit);
            require(target.turn.has_value(), "Missing relevant outgoing rotation.");
            if (angle == ".") angle = target.turn->angle;
            if (axis == ".") axis = target.turn->axis;
        }
        if (!theta.empty() && angle.find("theta") != std::string::npos)
            angle.replace(angle.find("theta"), 5, theta);
        return "A(" + angle + " " + (axis.empty() ? "2" : axis) + ")";
    }

    void resolve(ShapeDefinition &shape) {
        if (shape.resolved) return;
        location = shape.line;
        require(!shape.resolving, "Circular continuation.");
        shape.resolving = true;
        int count = 1;
        if (!shape.count.empty()) {
            require(shape.count.size() <= 3 && shape.count.find_first_not_of("0123456789") == std::string::npos,
                    "Expected a positive continuation count.");
            count = std::stoi(shape.count);
            require(count >= 1 && count <= 512, "Use 1 to 512 continuations.");
        }
        auto &body = shape.body;
        require(!body.empty() && body.find("->") == std::string::npos, "Missing or malformed shape body.");
        static const std::regex rotate(R"(R\s*\(\s*([^,\s()]+)(?:\s*,\s*|\s+)?([012.]?)\s*\))");
        static const std::regex nativeTurn(R"(A\s*\(\s*([^\s()]+)\s+([012])\s*\))");
        int depth = 0;
        std::string result;
        for (std::size_t i = 0; i < body.size();) {
            const char c = body[i];
            if (c == '[') ++depth;
            if (c == ']') require(--depth >= 0, "Unmatched closing bracket.");
            if (c == '.') {
                require(!shape.base.empty(), "Dot requires a continued shape.");
                appendCall(shape, reference(shape, shape.base, shape.implicit), depth, true, result);
                ++i;
                continue;
            }
            if (!std::isalpha(static_cast<unsigned char>(c))) { result += body[i++]; continue; }
            const std::size_t start = i;
            while (i < body.size() && (std::isalnum(static_cast<unsigned char>(body[i])) || body[i]=='_')) ++i;
            const auto name = body.substr(start, i - start);
            while (i < body.size() && std::isspace(static_cast<unsigned char>(body[i]))) ++i;
            if (i == body.size() || body[i] != '(') { result += body.substr(start, i-start); continue; }
            const auto begin = ++i;
            int level = 1;
            while (i < body.size() && level) {
                if (body[i] == '(') ++level;
                if (body[i] == ')') --level;
                ++i;
            }
            require(level == 0, "Unclosed argument list.");
            if (trim(body.substr(begin,i-begin-1)).empty()) {
                appendCall(shape, reference(shape,name,false), depth, false, result);
                continue;
            }
            std::string token = body.substr(start,i-start);
            std::smatch match;
            if (name == "R" && token.size() < 256 && std::regex_match(token,match,rotate))
                token = turnCommand(shape,match);
            if (!depth && token.size() < 256 && std::regex_match(token,match,nativeTurn))
                shape.turn = Turn{match[1],match[2]};
            result += token;
        }
        require(depth == 0, "Unclosed bracket.");
        require(1 + count * (shape.visits - 1) <= 4096 && rules.size() + count * (result.size()+1) < 250000,
                "Continuation expansion limit exceeded.");
        shape.visits = 1 + count * (shape.visits-1);
        auto &line = bodies.at(shape.line);
        line = shape.nativeName() + " ->";
        for (int i=0; i<count; ++i) line += " " + result;
        rules += line + "\n";
        shape.resolving = false;
        shape.resolved = true;
        lastResolved = &shape;
    }
};
} // namespace continuation
