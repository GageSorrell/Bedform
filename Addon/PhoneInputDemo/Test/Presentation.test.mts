/**
 * Host checks for the phone input demonstration's image sizing, octant cell counts and draft tails.
 *
 * @module @sorrell/phone-input-demo/Test/Presentation.test
 *
 * @file      Presentation.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { FitImage, ImageEdge, ImageResolution, OctantCells, PhoneMaxEdge, Tail }
    from "../Script/Presentation.js";
import Assert from "node:assert/strict";
import { ParseMode } from "../Tool/Build.mts";
import { test } from "node:test";

test("a square photo is drawn as 64 by 32 octant cells, two layout pixels per sample", () =>
{
    Assert.equal(ImageResolution, 128);
    Assert.equal(ImageEdge, 256);
    Assert.equal(PhoneMaxEdge, 256);
    Assert.deepEqual(OctantCells(256, 256, ImageResolution), { Height: 32,
        Width: 64 });
    Assert.deepEqual(OctantCells(4032, 3024, ImageResolution), { Height: 24,
        Width: 64 });
    Assert.deepEqual(OctantCells(3024, 4032, ImageResolution), { Height: 32,
        Width: 48 });
});

test("images fit their longest edge to the box and keep their aspect ratio", () =>
{
    Assert.deepEqual(FitImage(256, 128, 256), { Height: 128,
        Width: 256 });
    Assert.deepEqual(FitImage(3, 4000, 256), { Height: 256,
        Width: 1 });
    Assert.throws(() => FitImage(0, 10, 256), RangeError);
    Assert.throws(() => FitImage(10, 10, Number.NaN), RangeError);
});

test("drafts keep their last characters by code point behind an ellipsis", () =>
{
    Assert.equal(Tail("hello", 5), "hello");
    Assert.equal(Tail("hello world", 6), "…world");
    Assert.equal(Tail("a😀b😀c", 3), "…😀c");
    Assert.throws(() => Tail("x", 0), RangeError);
});

test("the mode argument is text or image", () =>
{
    Assert.equal(ParseMode("text"), "text");
    Assert.equal(ParseMode("image"), "image");
    Assert.throws(() => ParseMode(undefined));
    Assert.throws(() => ParseMode("video"));
});
