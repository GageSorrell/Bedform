// Declares the native startup splash preparation for Bedform Studio.
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Containers/UnrealString.h"

namespace BedformTheme
{
    /**
     * Points the stock platform splash at the packaged Bedform splash under ResourceDirectory, or at a
     * launch-specific composite under Saved when the project supplies EdSplash artwork. Must run before
     * FPlatformSplash::Show().
     */
    void PrepareSplash(const FString& ResourceDirectory);
}
