package kz.boviid.app

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kz.boviid.app.ui.AppViewModel
import kz.boviid.app.ui.BoviRoot
import kz.boviid.app.ui.theme.BoviTheme

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val container = (application as BoviApp).container
        setContent {
            val vm: AppViewModel = viewModel(factory = viewModelFactory { initializer { AppViewModel(container) } })
            BoviTheme { BoviRoot(vm, container) }
        }
    }
}
