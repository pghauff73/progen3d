#include "grammar.h"
#include "Context.h"
#include <cassert>
#include <cmath>
#include <iostream>
#include <random>
#include <sstream>
#include <vector>

// Headless definitions for the application's logging and random state.
std::mt19937_64 grammar_rng{73};
void debugout(const std::string &) {}
void errorout(std::string) {}

static std::vector<glm::mat4> build(const std::string &source, int count,
                                   bool contiguous=false, bool degenerate=false) {
    GrammarDocument document;
    document.loadFromSourceText(source);
    assert(document.error_details.empty());
    document.addContext();
    document.context->genPrimitives();
    document.generateGeometry();
    if (degenerate) {
        assert(!document.error_details.empty());
        for (const auto &issue : document.error_details)
            assert(issue.message.find("SIC003") != std::string::npos);
    } else assert(document.error_details.empty());
    std::vector<glm::mat4> result;
    for (const auto &part : document.context->primitive_instances) {
        if (contiguous) {
            auto bounds = document.context->getInstanceBounds(part);
            float center = 1.5f * static_cast<float>(result.size());
            assert(bounds.valid && bounds.min.x == center - 1 && bounds.max.x == center + .5f);
        }
        result.push_back(part.primary_transform);
    }
    assert(result.size() == static_cast<std::size_t>(count));
    return result;
}

static void reject(const std::string &source) {
    GrammarDocument document;
    document.loadFromSourceText(source);
    assert(!document.error_details.empty() && document.tokens_new.empty());
}

int main() {
    const std::string cube = "PI()-> [\n DSX(2 1 1)\n I( Cube gold 1)\n]";
    build("Start -> PI() : ....\n" + cube, 4, true);
    build("Start -> PI() : ....\nPI()-> [\nDSX(2 0 1)\nI( Cube gold 1)\n]", 4, true, true);
    build("PIx-> PI() : ...\nPIx() : ...\n" + cube, 9, true);
    build(cube + "\nPI() 3:.", 3, true);
    build("Start -> PI() 3:.\n" + cube, 3, true);
    const std::string seed = "Start -> Series(3)\nSeed() -> [ T(2 0 0) I(Cube gold 1) ] R(390,2) [ R(10,0) ]\nSeries(n) n: ";
    for (const auto &pair : std::vector<std::pair<std::string,std::string>>{
             {"R(. ,.)", "A(390 2)"}, {"R(. 1)", "A(390 1)"}, {"R(45 .)", "A(45 2)"}}) {
        const auto actual = build(seed + pair.first + " .", 3);
        const auto step = pair.second + " [ T(2 0 0) I(Cube gold 1) ] A(390 2) ";
        assert(actual == build("Start -> " + step + step + step, 3));
    }
    reject("Start -> Series(3)\nSeed() -> [ R(20,2) I(Cube gold 1) ]\nSeries(n) n: R(. 1) .");
    reject("Start -> Missing() : ...\n" + cube);
    reject(cube + "\nPI() 513:.");
    reject("X-> Y() : ...\nY-> X() : ...");
    reject(cube + "\nPI() 100:.\nPI() 100:.");
    build("Start -> I(Cube gold 1)", 1);
    std::cout << "PASS native Linux continued shapes, bounds, rotation slots, diagnostics and limits\n";
}
